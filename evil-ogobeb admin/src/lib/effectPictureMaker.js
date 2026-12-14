/* Draws an SVGA or video in the browser and returns its still picture (rules: effectPicture.js). Nothing here talks to the server. */
import { PICTURE_SAMPLES, PICTURE_DRAW_WIDTH, sampleFrame, measureFrame, pickBest, cutRect } from './effectPicture.js'

const WAIT_MS = 20000

const within = (promise, what) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`${what} took too long`)), WAIT_MS)
  promise.then((v) => { clearTimeout(timer); resolve(v) }, (e) => { clearTimeout(timer); reject(e) })
})

function canvasOf(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

/* `draw(ctx, i, width, height)` paints sample i. Keeps the best-scoring sample. */
async function bestOf(width, height, darkIsEmpty, draw) {
  const scale = Math.min(1, PICTURE_DRAW_WIDTH / width)
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const frames = []
  const canvases = []
  for (let i = 0; i < PICTURE_SAMPLES; i++) {
    const canvas = canvasOf(w, h)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    await draw(ctx, i, w, h)
    frames.push(measureFrame(ctx.getImageData(0, 0, w, h).data, w, h, darkIsEmpty))
    canvases.push(canvas)
  }
  const best = pickBest(frames)
  if (best < 0) throw new Error('Nothing is drawn in that animation')
  const cut = cutRect(frames[best].box, w, h)
  const out = canvasOf(cut.outWidth, cut.outHeight)
  const ctx = out.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(canvases[best], cut.x, cut.y, cut.width, cut.height, 0, 0, cut.outWidth, cut.outHeight)
  const blob = await new Promise((resolve) => out.toBlob(resolve, 'image/webp', 0.8))
  if (!blob) throw new Error('This browser could not save the picture')
  return blob // a browser that cannot write WebP gives a PNG here: blob.type says which
}

/* The pictures packed inside an SVGA, decoded before drawing (the library's own loading cannot be awaited, and skips some formats). */
async function decodeImages(images) {
  const head = { iVBO: 'png', '/9j/': 'jpeg', UklG: 'webp', R0lG: 'gif' }
  const out = []
  await Promise.all(Object.entries(images || {}).map(async ([key, base64]) => {
    const kind = head[String(base64).slice(0, 4)]
    if (!kind) return // a sound
    const image = new Image()
    image.src = `data:image/${kind};base64,${base64}`
    try { await image.decode() } catch { return }
    out.push([key.replace('.matte', ''), image])
  }))
  return out
}

async function fromSvga(url) {
  const mod = await import('svgaplayerweb')
  const SVGA = mod.default || mod
  const movie = await within(new Promise((resolve, reject) => {
    new SVGA.Parser().load(url, resolve, () => reject(new Error('That SVGA file could not be read')))
  }), 'Reading the animation')
  const { width, height } = movie.videoSize || {}
  if (!(width > 0 && height > 0 && movie.frames > 0)) throw new Error('That SVGA file could not be read')
  const images = await decodeImages(movie.images)
  movie.images = {}
  movie.audios = []
  const player = new SVGA.Player() // no container: it draws at the animation's own size on a canvas of its own
  images.forEach(([key, image]) => player.setImage(image, key))
  player.setVideoItem(movie)
  try {
    return await bestOf(width, height, false, (ctx, i, w, h) => {
      player.stepToFrame(sampleFrame(i, movie.frames), false)
      player.drawOnContext(ctx, 0, 0, w, h)
    })
  } finally {
    player.stopAnimation(true)
  }
}

const once = (target, event, what) => within(new Promise((resolve, reject) => {
  target.addEventListener(event, resolve, { once: true })
  target.addEventListener('error', () => reject(new Error(`${what} failed`)), { once: true })
}), what)

async function fromVideo(url) {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  const loaded = once(video, 'loadeddata', 'Reading the video')
  video.src = url
  try {
    await loaded
    const { videoWidth: width, videoHeight: height, duration } = video
    if (!(width > 0 && height > 0 && duration > 0)) throw new Error('That video could not be read')
    return await bestOf(width, height, true, async (ctx, i, w, h) => {
      const seeked = once(video, 'seeked', 'Reading the video')
      video.currentTime = ((i + 0.5) / PICTURE_SAMPLES) * duration
      await seeked
      ctx.drawImage(video, 0, 0, w, h)
    })
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}

/* `kind` is mediaKind() of the file: 'svga' or 'video'. `source` is the picked File or a downloaded Blob. */
export async function makePicture(source, kind) {
  const url = URL.createObjectURL(source)
  try {
    return kind === 'svga' ? await fromSvga(url) : await fromVideo(url)
  } finally {
    URL.revokeObjectURL(url)
  }
}
