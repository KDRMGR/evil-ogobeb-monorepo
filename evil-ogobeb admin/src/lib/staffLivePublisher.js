/* The browser's side of "Go live": the camera and microphone, and the MS cloud (LiveKit) connection that sends them into the live.
   Same connection settings as the Stream Test (src/lib/streamTest/adapters.js, proven against the MS cloud server): singlePeerConnection: false, no simulcast, VP8.
   livekit-client is loaded only when somebody actually goes live (it is a big library). */
import { peakLevel } from './staffLiveRules.js'

/* Portrait is what the phone app's live screen is made for; a phone's browser gives it, a laptop camera gives its own landscape picture (the page says what it got). */
export const VIDEO_CONSTRAINTS = { width: { ideal: 720 }, height: { ideal: 1280 }, aspectRatio: { ideal: 9 / 16 }, frameRate: { ideal: 24, max: 30 } }
export const AUDIO_CONSTRAINTS = { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
const MAX_VIDEO_BITRATE = 1_200_000

/* The camera and microphone; with `audioOnly` (an audio live) just the microphone. */
export async function openCamera({ videoDeviceId, audioDeviceId, facing = 'user', audioOnly = false } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('This browser cannot use a camera or microphone here (it needs a secure https page).'), { name: 'NotSupportedError' })
  const video = { ...VIDEO_CONSTRAINTS, ...(videoDeviceId ? { deviceId: { exact: videoDeviceId } } : { facingMode: facing }) }
  const audio = { ...AUDIO_CONSTRAINTS, ...(audioDeviceId ? { deviceId: { exact: audioDeviceId } } : {}) }
  return navigator.mediaDevices.getUserMedia({ video: audioOnly ? false : video, audio })
}

/* Calls onLevel(0..1) about 12 times a second with how loud the microphone is, so an audio live can show that the microphone hears you. Returns the function that stops it. */
export function watchMicLevel(stream, onLevel) {
  const Ctx = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null
  const tracks = stream?.getAudioTracks?.() || []
  if (!Ctx || !tracks.length) return () => {}
  let ctx = null
  let source = null
  let timer = 0
  try {
    ctx = new Ctx()
    source = ctx.createMediaStreamSource(new MediaStream(tracks))
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 512
    source.connect(analyser)
    const bytes = new Uint8Array(analyser.fftSize)
    timer = setInterval(() => { analyser.getByteTimeDomainData(bytes); onLevel(peakLevel(bytes)) }, 80)
  } catch {
    return () => {}
  }
  return () => {
    clearInterval(timer)
    try { source?.disconnect() } catch { /* gone */ }
    try { ctx?.close() } catch { /* gone */ }
  }
}

export function stopStream(stream) {
  for (const t of stream?.getTracks?.() || []) { try { t.stop() } catch { /* already stopped */ } }
}

export async function listDevices() {
  const all = await navigator.mediaDevices.enumerateDevices()
  return {
    cameras: all.filter((d) => d.kind === 'videoinput').map((d, i) => ({ value: d.deviceId, label: d.label || `Camera ${i + 1}` })),
    mics: all.filter((d) => d.kind === 'audioinput').map((d, i) => ({ value: d.deviceId, label: d.label || `Microphone ${i + 1}` })),
  }
}

/* Connects to the room and publishes the stream's picture and sound. Returns { setMic(on), setCamera(on), stop() } and calls onState('live' | 'reconnecting' | 'lost'). */
export async function startBroadcast({ url, token, stream, onState }) {
  const lk = await import('livekit-client')
  const room = new lk.Room({ adaptiveStream: false, dynacast: false, singlePeerConnection: false })
  room
    .on(lk.RoomEvent.Reconnecting, () => onState?.('reconnecting'))
    .on(lk.RoomEvent.Reconnected, () => onState?.('live'))
    .on(lk.RoomEvent.Disconnected, () => onState?.('lost'))
  await room.connect(url, token)
  const v = stream.getVideoTracks()[0]
  const a = stream.getAudioTracks()[0]
  let pubV = null
  let pubA = null
  if (v) {
    const s = v.getSettings?.() || {}
    pubV = await room.localParticipant.publishTrack(v, {
      source: lk.Track.Source.Camera, name: 'panel-video', simulcast: false, videoCodec: 'vp8',
      videoEncoding: { maxBitrate: MAX_VIDEO_BITRATE, maxFramerate: Math.min(s.frameRate || 24, 30) },
    })
  }
  if (a) pubA = await room.localParticipant.publishTrack(a, { source: lk.Track.Source.Microphone, name: 'panel-audio' })
  onState?.('live')
  return {
    // LiveKit mutes a track you handed it by switching the track off AND telling the server, so viewers see "muted", not a frozen picture
    async setMic(on) { if (pubA) await (on ? pubA.unmute() : pubA.mute()) },
    async setCamera(on) { if (pubV) await (on ? pubV.unmute() : pubV.mute()) },
    async stop() { try { await room.disconnect() } catch { /* gone */ } },
  }
}
