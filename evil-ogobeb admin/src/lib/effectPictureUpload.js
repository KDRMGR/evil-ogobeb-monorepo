/* Makes a still picture and puts it in storage next to the gift files. */
import { makePicture } from './effectPictureMaker.js'
import { needsPicture } from './effectPicture.js'
import { mediaKind } from './mediaTypes.js'
import { uploadMedia } from './storage.js'

async function upload(source, url) {
  const blob = await makePicture(source, mediaKind(url))
  const ext = blob.type === 'image/webp' ? 'webp' : 'png'
  return uploadMedia('gift-assets', 'effect-pictures', new File([blob], `picture.${ext}`, { type: blob.type }))
}

/* For a file just picked in a form (already uploaded to `url`). '' when the file needs no picture. */
export const pictureForUpload = async (file, url) => (needsPicture(url) ? upload(file, url) : '')

/* For an animation that is already on the server and has no picture. */
export async function pictureForStored(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error('The animation file could not be downloaded')
  return upload(await res.blob(), url)
}

export const PICTURE_FILL = {
  field: 'picture_url',
  label: 'Making the still picture…',
  failed: 'The file is uploaded, but its still picture could not be made. You can upload one under "Still picture".',
  make: pictureForUpload,
}

export const PICTURE_FIELD = {
  name: 'picture_url', label: 'Still picture', type: 'image', accept: 'image/png,image/webp,image/jpeg', clearable: true, full: true, fit: 'contain',
  onUpload: (file) => uploadMedia('gift-assets', 'effect-pictures', file),
  hint: 'Phones show this while an SVGA or MP4 loads, or if they cannot play it. It is made for you when you upload the animation; replace it if the moment chosen is poor.',
}
