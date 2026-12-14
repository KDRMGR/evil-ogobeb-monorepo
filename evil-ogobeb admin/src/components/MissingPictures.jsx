import { useState } from 'react'
import { Card, Button, useToast } from './ui.jsx'
import { pictureForStored } from '../lib/effectPictureUpload.js'

/* "Some animations have no still picture": makes them one by one. Shown only when there is something to do
   (added before this panel version, made from a VIP picture, or a picture that could not be made at upload). */
export default function MissingPictures({ items, save, onDone }) {
  const toast = useToast()
  const [progress, setProgress] = useState('')
  if (!items.length && !progress) return null

  const run = async () => {
    let made = 0
    const failed = []
    for (const [i, item] of items.entries()) {
      setProgress(`Making ${i + 1} of ${items.length}…`)
      try {
        await save(item.id, await pictureForStored(item.url))
        made++
      } catch {
        failed.push(item.name)
      }
    }
    setProgress('')
    toast(failed.length ? `${made} made. Could not make: ${failed.join(', ')}` : `${made} still picture${made === 1 ? '' : 's'} made`)
    onDone()
  }

  return (
    <Card className="mb-16">
      <div className="card__body hstack" style={{ gap: 12, justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13 }}>
          {items.length} animation{items.length === 1 ? ' has' : 's have'} no still picture yet: {items.map((i) => i.name).join(', ')}
        </span>
        <Button variant="primary" onClick={run} disabled={!!progress}>{progress || 'Make pictures'}</Button>
      </div>
    </Card>
  )
}
