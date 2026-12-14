/* The still picture of a gift or entry effect (owner, 2026-12-08). The app shows it while an animation is still loading, or when a phone can't play it.
   This file is the rules (which files need one, which frame to take, how to cut it); effectPictureMaker.js draws in the browser.
   The frame choosing is the same as the app repo's tool/gift_thumbs, which made the pictures that came inside the app. */
import { mediaKind } from './mediaTypes.js'
import { missesColumn } from './panelRules.js'

export const PICTURE_SAMPLES = 16
export const PICTURE_LONG_SIDE = 400
export const PICTURE_DRAW_WIDTH = 750 // frames are looked at no wider than this

/* Only an SVGA or a video needs one: a picture, GIF or SVG file already shows itself. */
export const needsPicture = (url) => ['svga', 'video'].includes(mediaKind(url))

export function effectFileName(url) {
  const path = String(url || '').split('?')[0].split('#')[0]
  const file = path.slice(path.lastIndexOf('/') + 1)
  const dot = file.lastIndexOf('.')
  return dot < 0 ? file : file.slice(0, dot)
}

/* The animation files whose picture came inside the app (hand-checked, 2026-12-08). "Make missing pictures" leaves them alone,
   so an automatic picture never replaces a chosen one. This list does not grow: later files get their picture from the panel. */
export const BUILT_INTO_APP = new Set([
  '01fc1996-97bc-42ee-a53c-a1fc02d4328e',
  '06d9bb97-6501-4b4f-927d-a6ec410e83f8',
  '0e7ed0db-6914-43fb-a1a8-2470d0d4f656',
  '0f801c3a-7b2b-4b58-877e-6ab5a1154671',
  '12391d5b-39f4-406a-9f8d-5b84a93bcdce',
  '1c368f96-ce8b-401c-aa01-5bb77adadca9',
  '1f6a9ce3-2227-446e-8c70-c1d5d2649e0d',
  '1fa74323-68d1-4c05-a3b9-faebe7c20a52',
  '23f4e171-e1f1-4fe1-a380-7c17a0956157',
  '253ac37b-9a6a-4948-8e1f-a85980923026',
  '2bf55c37-9360-4de4-ab5c-dde8d56edaf4',
  '2d81324a-1529-4265-ae5a-3ae822c30a69',
  '3328ddc7-bde0-452f-8015-5ed12b368643',
  '4011043f-108c-4aab-bae2-5f6644db2a61',
  '460fcc97-fa9d-49de-aafc-3e23e4de1558',
  '595906d7-73a5-47fe-b6c5-b1c149acbcf7',
  '5e929ce0-850a-4b7a-ac4f-57484ca0ef47',
  '6194cf75-aa35-4975-8152-15fd86b10bde',
  '61d1b0dd-1dba-4c5c-818c-e1b43a4af5c8',
  '62bd0684-030d-44c2-8c11-77400cd2665b',
  '64a78b3d-4abe-4e5e-a821-e9a38d63952e',
  '668cff56-3cd3-482d-8728-27bb7c2680bd',
  '6bf55b14-f939-48bd-b210-443e359c28ff',
  '720735dc-fa9a-484d-a9ef-aa8231730324',
  '75e35cc6-fbf5-4760-8a93-ad25aa894d18',
  '8e1df2cc-96a5-4575-8dc5-93e209206c54',
  '992c2330-8d4c-4ab6-b4eb-82fba677b020',
  '9a03bf3c-a121-4525-b4d1-aa2d3835ce13',
  '9ac8e4ed-001d-4ebd-b5bc-d863413baaeb',
  '9c9b145b-516e-422c-8339-1f04358702ae',
  '9d69ffbc-f7b5-4a95-9eb6-5ec16cbd479b',
  'a7791ea4-9e86-4b0f-942b-340f9463ba0d',
  'aeb52dca-1510-4e13-8115-f094af488a01',
  'b1c11814-ee90-4a47-9a16-084a4a56582c',
  'bc675640-3629-44a4-b7da-5f1864c29cfb',
  'bfc3a8c2-2f60-4965-a950-11d7e14a5f67',
  'c2eeacb8-82b6-43bf-a555-0220c1748e44',
  'c5b0833c-e5f4-4f5b-871b-da347012b14f',
  'c62f6156-c80f-4a53-a7f4-99bddac65bb8',
  'deac8dc8-46db-43e1-98ed-01a98819c3ec',
  'df6320b1-fc47-4467-83c6-3f121fbeee73',
  'e4fce26e-cdf7-4d99-a7b9-45486f014247',
  'f3f023b1-1a65-4611-887c-f2fe92137ab8',
  'fc467d67-e176-421d-a560-46576f186217',
])

/* `pictureUrl === null` means the database holds none; `undefined` means this database has no such column yet (nothing to do then). */
export const lacksPicture = (url, pictureUrl) => pictureUrl === null && needsPicture(url) && !BUILT_INTO_APP.has(effectFileName(url))

export const sampleFrame = (i, frames, samples = PICTURE_SAMPLES) => Math.floor(((i + 0.5) / samples) * frames)

/* One sampled frame: how much of it is drawn, how varied the drawing is and the box around it. `data` is RGBA, `w` x `h`.
   A video has no transparency, so for it near-black counts as empty. */
export function measureFrame(data, w, h, darkIsEmpty) {
  let minX = w
  let minY = h
  let maxX = -1
  let maxY = -1
  let filled = 0
  const colours = new Set()
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      if (darkIsEmpty ? r + g + b <= 60 : data[i + 3] <= 40) continue
      filled++
      colours.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4))
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  const box = maxX < 0
    ? { x: 0, y: 0, width: w, height: h }
    : { x: minX, y: minY, width: Math.min(w, maxX + 2) - minX, height: Math.min(h, maxY + 2) - minY }
  const coverage = filled / ((w / 2) * (h / 2))
  // a lot of varied drawing is best; a flash that fills the whole screen scores low
  const spread = coverage <= 0.7 ? coverage : Math.max(0.05, 0.7 - (coverage - 0.7) * 1.5)
  return { box, coverage, score: spread * (0.15 + Math.min(colours.size / 400, 1)) }
}

/* The best sample, or -1 when nothing at all was drawn on any of them. */
export function pickBest(frames) {
  let best = -1
  frames.forEach((f, i) => { if (f.coverage > 0 && (best < 0 || f.score > frames[best].score)) best = i })
  return best
}

/* The part of a `w` x `h` frame to keep (the drawing, with a little air) and the size to save it at. */
export function cutRect(box, w, h, longSide = PICTURE_LONG_SIDE) {
  const air = Math.max(box.width, box.height) * 0.03
  const x = Math.max(0, box.x - air)
  const y = Math.max(0, box.y - air)
  const width = Math.min(w, box.x + box.width + air) - x
  const height = Math.min(h, box.y + box.height + air) - y
  const scale = Math.min(longSide / Math.max(width, height), 1.5)
  return { x, y, width, height, outWidth: Math.max(1, Math.round(width * scale)), outHeight: Math.max(1, Math.round(height * scale)) }
}

/* `save(patch)` is a Supabase write. On a database without `picture_url` the rest is saved as it always was. */
export async function savingPicture(patch, save) {
  const res = await save(patch)
  if (!res.error || !('picture_url' in patch) || !missesColumn(res.error, 'picture_url')) return res
  const { picture_url: _, ...rest } = patch
  return save(rest)
}
