import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  needsPicture, effectFileName, lacksPicture, sampleFrame, measureFrame, pickBest, cutRect, savingPicture, BUILT_INTO_APP,
} from './effectPicture.js'

/* A w x h RGBA frame, empty except the boxes drawn: [x, y, width, height, r, g, b, a] */
function frame(w, h, ...boxes) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (const [x0, y0, bw, bh, r, g, b, a] of boxes) {
    for (let y = y0; y < y0 + bh; y++) {
      for (let x = x0; x < x0 + bw; x++) data.set([r, g, b, a], (y * w + x) * 4)
    }
  }
  return data
}

test('only SVGA and video need a still picture', () => {
  for (const url of ['a/b.svga', 'a/b.MP4?v=1', 'a/b.webm']) assert.equal(needsPicture(url), true, url)
  for (const url of ['a/b.png', 'a/b.gif', 'a/b.webp', 'a/b.svg', '', null]) assert.equal(needsPicture(url), false, String(url))
})

test('the file name is what the app matches its built-in pictures by', () => {
  assert.equal(effectFileName('https://x/gift-assets/gifts/5959.svga?x=1#y'), '5959')
  assert.equal(BUILT_INTO_APP.size, 44)
})

test('an animation lacks a picture only when the database says none and the app has none built in', () => {
  const builtIn = [...BUILT_INTO_APP][0]
  assert.equal(lacksPicture('https://x/gifts/new.svga', null), true)
  assert.equal(lacksPicture('https://x/gifts/new.svga', 'https://x/p.webp'), false)
  assert.equal(lacksPicture('https://x/gifts/new.svga', undefined), false) // a database without the column
  assert.equal(lacksPicture('https://x/gifts/new.png', null), false)
  assert.equal(lacksPicture(`https://x/gifts/${builtIn}.svga`, null), false)
})

test('samples are spread over the whole animation and stay inside it', () => {
  const picks = Array.from({ length: 16 }, (_, i) => sampleFrame(i, 100))
  assert.equal(picks[0], 3)
  assert.equal(picks[15], 96)
  assert.equal(sampleFrame(15, 1), 0)
})

test('a frame is measured: how much is drawn and where', () => {
  const m = measureFrame(frame(40, 40, [10, 20, 10, 8, 200, 100, 50, 255]), 40, 40, false)
  assert.deepEqual(m.box, { x: 10, y: 20, width: 10, height: 8 })
  assert.equal(m.coverage, 20 / 400)
  assert.ok(m.score > 0)
  // see-through pixels do not count; near-black does not count in a video
  assert.equal(measureFrame(frame(40, 40, [0, 0, 40, 40, 200, 100, 50, 30]), 40, 40, false).coverage, 0)
  assert.equal(measureFrame(frame(40, 40, [0, 0, 40, 40, 10, 10, 10, 255]), 40, 40, true).coverage, 0)
})

test('the best frame has the most drawing, but not a flash filling the screen; an empty animation has none', () => {
  const measured = (box) => measureFrame(frame(40, 40, box), 40, 40, false)
  const small = measured([0, 0, 8, 8, 200, 0, 0, 255])
  const big = measured([0, 0, 24, 24, 200, 0, 0, 255])
  const flash = measured([0, 0, 40, 40, 255, 255, 255, 255])
  const empty = measureFrame(frame(40, 40), 40, 40, false)
  assert.equal(pickBest([empty, small, big, flash]), 2)
  assert.equal(pickBest([empty, empty]), -1)
})

test('the picture is cut to the drawing, at most 400 on its long side and never blown up past 1.5x', () => {
  const big = cutRect({ x: 100, y: 200, width: 500, height: 1000 }, 750, 1334)
  assert.equal(big.outHeight, 400)
  assert.ok(big.outWidth < big.outHeight)
  assert.ok(big.x < 100 && big.y < 200) // a little air around it
  const tiny = cutRect({ x: 0, y: 0, width: 100, height: 100 }, 750, 1334)
  assert.equal(tiny.x, 0)
  assert.equal(tiny.outWidth, Math.round(tiny.width * 1.5))
})

test('on a database without picture_url the rest is still saved', async () => {
  const calls = []
  const save = async (patch) => {
    calls.push(patch)
    return 'picture_url' in patch
      ? { error: { message: "Could not find the 'picture_url' column of 'gifts' in the schema cache" } }
      : { data: patch, error: null }
  }
  const res = await savingPicture({ name: 'Rose', picture_url: 'u' }, save)
  assert.equal(res.error, null)
  assert.deepEqual(calls[1], { name: 'Rose' })
  // any other refusal is passed on as it is
  const refused = await savingPicture({ name: 'Rose', picture_url: 'u' }, async () => ({ error: { message: 'permission denied' } }))
  assert.equal(refused.error.message, 'permission denied')
})
