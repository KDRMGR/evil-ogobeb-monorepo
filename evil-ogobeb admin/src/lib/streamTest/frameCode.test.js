import test from 'node:test'
import assert from 'node:assert/strict'
import { GRID, FRAME_NUMBER_MAX, checksum, encodeBits, decodeBits, decodeFrameCode } from './frameCode.js'

/* a W x H RGBA picture with the barcode of n painted at (x0, y0), squares of `cell`; `shade(luma, x, y)` can damage it */
function picture(n, { cell = 40, w = 320, h = 240, x0 = 0, y0 = 0, shade = (v) => v } = {}) {
  const rgba = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y * w + x) * 4
    const v = shade(60, x, y)   // the background (a mid-dark grey, like the test's moving bar area)
    rgba[p] = rgba[p + 1] = rgba[p + 2] = v; rgba[p + 3] = 255
  }
  const bits = encodeBits(n)
  for (let i = 0; i < bits.length; i++) {
    const sx = x0 + (i % GRID.cols) * cell, sy = y0 + Math.floor(i / GRID.cols) * cell
    for (let y = sy; y < sy + cell; y++) for (let x = sx; x < sx + cell; x++) {
      const p = (y * w + x) * 4
      const v = shade(bits[i] ? 255 : 0, x, y)
      rgba[p] = rgba[p + 1] = rgba[p + 2] = v
    }
  }
  return { rgba, w }
}

test('32 squares: 24 bits of number and 8 of checksum, most significant first', () => {
  assert.equal(GRID.cols * GRID.rows, 32)
  const bits = encodeBits(0x000001)
  assert.equal(bits.length, 32)
  assert.deepEqual(bits.slice(0, 24).join(''), '000000000000000000000001')
  assert.deepEqual(bits.slice(24), checksum(1).toString(2).padStart(8, '0').split('').map(Number))
})

test('every kind of number survives encode then decode, the ends of the range too', () => {
  for (const n of [0, 1, 2, 255, 256, 65535, 65536, 123456, 0xabcdef, FRAME_NUMBER_MAX]) assert.equal(decodeBits(encodeBits(n)), n)
  for (let n = 1; n <= 2000; n++) assert.equal(decodeBits(encodeBits(n)), n)
})

test('numbers outside the range are refused', () => {
  for (const bad of [-1, 1.5, FRAME_NUMBER_MAX + 1, NaN, '5']) assert.throws(() => encodeBits(bad), RangeError)
})

test('one flipped square is rejected, not read as another frame', () => {
  for (const n of [1, 77, 5000, 0xabcdef]) {
    for (let i = 0; i < 32; i++) {
      const bits = encodeBits(n); bits[i] ^= 1
      assert.equal(decodeBits(bits), null, `frame ${n}, square ${i}`)
    }
  }
})

test('two flipped squares are caught nearly always (CRC-8: a few collisions are possible, never many)', () => {
  let wrong = 0, tries = 0
  for (let n = 1; n <= 300; n++) for (let i = 0; i < 31; i += 5) {
    const bits = encodeBits(n); bits[i] ^= 1; bits[i + 1] ^= 1
    tries++
    if (decodeBits(bits) !== null) wrong++
  }
  assert.ok(wrong / tries < 0.01, `${wrong} of ${tries} accepted`)
})

test('an all-black, an all-white and a flat grey picture are not codes', () => {
  assert.equal(decodeBits(new Array(32).fill(0)), null)
  assert.equal(decodeBits(new Array(32).fill(1)), null)
  for (const v of [0, 255, 128, 127]) {
    const rgba = new Uint8ClampedArray(320 * 240 * 4).fill(v)
    assert.equal(decodeFrameCode(rgba, 320, 40), null, `flat ${v}`)
  }
})

test('wrong length bits are not codes', () => {
  assert.equal(decodeBits([]), null)
  assert.equal(decodeBits(new Array(31).fill(1)), null)
  assert.equal(decodeBits('x'), null)
})

test('read back from a clean picture, wherever the barcode sits', () => {
  for (const n of [1, 12345, 0xabcdef]) {
    const a = picture(n); assert.equal(decodeFrameCode(a.rgba, a.w, 40), n)
    const b = picture(n, { x0: 8, y0: 20 }); assert.equal(decodeFrameCode(b.rgba, b.w, 40, 8, 20), n)
  }
})

test('read back through compression-like damage: noise, a brightness shift, and washed-out contrast', () => {
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  const noisy = (v) => Math.max(0, Math.min(255, v + (rnd() - 0.5) * 90))               // +-45 of noise on every pixel
  for (const n of [3, 999, 424242]) {
    const p = picture(n, { shade: (v) => noisy(v) }); assert.equal(decodeFrameCode(p.rgba, p.w, 40), n, 'noise')
    const q = picture(n, { shade: (v) => noisy(v * 0.6 + 40) }); assert.equal(decodeFrameCode(q.rgba, q.w, 40), n, 'low contrast 40..193')
  }
})

test('read back when the edges of every square are smeared (a blur at the borders of 6 pixels)', () => {
  for (const n of [5, 31337]) {
    const cell = 40
    const p = picture(n, { cell, shade: (v, x, y) => {
      const nearEdge = (x % cell) < 6 || (x % cell) > cell - 7 || (y % cell) < 6 || (y % cell) > cell - 7
      return nearEdge ? 128 : v
    } })
    assert.equal(decodeFrameCode(p.rgba, p.w, cell), n)
  }
})

test('a picture that is mostly garbage is rejected rather than misread', () => {
  let seed = 3; const rnd = () => (seed = (seed * 1664525 + 1013904223) & 0x7fffffff) / 0x7fffffff
  let accepted = 0
  for (let i = 0; i < 400; i++) {
    const rgba = new Uint8ClampedArray(320 * 240 * 4)
    for (let p = 0; p < rgba.length; p += 4) { const v = rnd() < 0.5 ? 0 : 255; rgba[p] = rgba[p + 1] = rgba[p + 2] = v; rgba[p + 3] = 255 }
    if (decodeFrameCode(rgba, 320, 40) !== null) accepted++
  }
  assert.ok(accepted <= 2, `${accepted} of 400 random pictures were accepted (about 1 in 256 is the checksum's own limit)`)
})
