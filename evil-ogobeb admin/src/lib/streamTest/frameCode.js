/* The "frame barcode" of the Stream Test: every video frame the test sends carries its own number as a grid of black and white squares, so the receiving side (the same page,
   the same clock) can read which frame arrived and work out how long it took. Big squares survive video compression and scaling; a checksum rejects a frame that was
   damaged on the way (it is simply not counted).

   Grid: 8 columns x 4 rows = 32 squares: 24 bits for the frame number (most significant first, row by row) and 8 bits of checksum. White = 1, black = 0.
   Pure functions on plain arrays (RGBA, the shape ImageData.data has) so Node can test them. */

export const GRID = { cols: 8, rows: 4, dataBits: 24 }
export const FRAME_NUMBER_MAX = 2 ** GRID.dataBits - 1

/* CRC-8 (polynomial 0x07) of the 3 bytes of the number, then XOR 0xA5 so that an all-black picture (number 0, checksum 0) and a flat grey one are NOT valid codes. */
export function checksum(n) {
  let crc = 0
  for (const byte of [(n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = (crc & 0x80) ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff
  }
  return crc ^ 0xa5
}

/* The 32 bits (0 / 1) of frame number n. */
export function encodeBits(n) {
  if (!Number.isInteger(n) || n < 0 || n > FRAME_NUMBER_MAX) throw new RangeError(`frame number out of range: ${n}`)
  const word = ((n << 8) | checksum(n)) >>> 0   // 24 bits of number, 8 of checksum
  const bits = []
  for (let i = 31; i >= 0; i--) bits.push((word >>> i) & 1)
  return bits
}

/* 32 bits back to the frame number, or null when the checksum does not match (or the bits are not 32). */
export function decodeBits(bits) {
  if (!Array.isArray(bits) || bits.length !== GRID.cols * GRID.rows) return null
  let word = 0
  for (const b of bits) word = ((word << 1) | (b ? 1 : 0)) >>> 0
  const n = word >>> 8
  return (word & 0xff) === checksum(n) ? n : null
}

/* Draws the barcode of frame n into a canvas 2D context, squares of `cell` pixels, from (x0, y0). Browser only. */
export function drawFrameCode(ctx, n, cell, x0 = 0, y0 = 0) {
  const bits = encodeBits(n)
  for (let i = 0; i < bits.length; i++) {
    ctx.fillStyle = bits[i] ? '#fff' : '#000'
    ctx.fillRect(x0 + (i % GRID.cols) * cell, y0 + Math.floor(i / GRID.cols) * cell, cell, cell)
  }
}

/* Reads the barcode out of a picture: `rgba` is ImageData.data of an image `width` pixels wide whose barcode sits at (x0, y0) with squares of `cell` pixels (draw the received
   video into a canvas of the SAME size as the sender's, so a scaled-down video still lines up). Each square is judged by the average brightness of its middle half. */
export function decodeFrameCode(rgba, width, cell, x0 = 0, y0 = 0) {
  const bits = []
  const inset = Math.floor(cell / 4)
  const span = cell - 2 * inset
  if (span < 1) return null
  for (let i = 0; i < GRID.cols * GRID.rows; i++) {
    const sx = x0 + (i % GRID.cols) * cell + inset
    const sy = y0 + Math.floor(i / GRID.cols) * cell + inset
    let sum = 0
    for (let y = sy; y < sy + span; y++) {
      for (let x = sx; x < sx + span; x++) {
        const p = (y * width + x) * 4
        sum += rgba[p] * 0.299 + rgba[p + 1] * 0.587 + rgba[p + 2] * 0.114
      }
    }
    bits.push(sum / (span * span) >= 128 ? 1 : 0)
  }
  return decodeBits(bits)
}
