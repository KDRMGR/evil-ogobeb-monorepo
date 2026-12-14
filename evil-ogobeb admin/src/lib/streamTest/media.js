/* Browser-only media for the Stream Test (nothing here needs a camera or a microphone):
   - SENDER: a canvas that paints a numbered picture (the frame barcode, plus a moving bar so the video encoder has real motion) and a WebAudio oscillator that beeps for 150 ms every
     3 seconds. Each frame / beep notes the moment it was made (performance.now()).
   - RECEIVER: takes the incoming video and audio tracks, reads the barcode off every frame it shows and listens for the beeps, and subtracts the send time: that is the delay.
   Sender and receiver live in the SAME page, so they share one clock and nothing has to be synchronised. */
import { GRID, drawFrameCode, decodeFrameCode } from './frameCode.js'

export const PRESETS = {
  low: { id: 'low', label: 'Low (320 x 240, 15 fps)', width: 320, height: 240, fps: 15, kbps: 300 },
  standard: { id: 'standard', label: 'Standard (640 x 360, 15 fps)', width: 640, height: 360, fps: 15, kbps: 700 },
}
export const BEEP_EVERY_MS = 3000
const BEEP_MS = 150

const now = () => performance.now()

export function createSenderMedia({ width, height, fps, withAudio }) {
  const canvas = document.createElement('canvas')
  canvas.width = width; canvas.height = height
  const ctx = canvas.getContext('2d', { alpha: false })
  const cell = width / GRID.cols
  const barH = cell * GRID.rows
  const sentAt = new Map()      // frame number -> performance.now() when it was painted
  let frameNo = 0
  let hiddenMs = 0, hiddenSince = document.hidden ? now() : null
  const onVisibility = () => { if (document.hidden) hiddenSince = now(); else if (hiddenSince !== null) { hiddenMs += now() - hiddenSince; hiddenSince = null } }
  document.addEventListener('visibilitychange', onVisibility)

  // paint one frame; when the browser lets us ask for a frame NOW (Chrome, Firefox: captureStream(0) + requestFrame) the capture happens right after the paint, so the
  // send time is exact; otherwise (Safari) the capture runs on its own clock and the time is right to within one frame
  let stream = canvas.captureStream(0)
  let videoTrack = stream.getVideoTracks()[0]
  const manual = typeof videoTrack.requestFrame === 'function'
  if (!manual) { videoTrack.stop(); stream = canvas.captureStream(fps); videoTrack = stream.getVideoTracks()[0] }
  function paint() {
    frameNo += 1
    ctx.fillStyle = '#1b1b3a'; ctx.fillRect(0, 0, width, height)
    drawFrameCode(ctx, frameNo, cell)
    const t = now()
    const bx = ((t / 5) % (width + 80)) - 80
    ctx.fillStyle = '#ff7a1a'; ctx.fillRect(bx, barH + 6, 80, Math.max(6, height - barH - 12))
    ctx.fillStyle = '#fff'; ctx.font = `${Math.max(12, Math.floor(cell / 3))}px monospace`; ctx.fillText(`stream test  #${frameNo}`, 8, height - 10)
    sentAt.set(frameNo, now())
    if (sentAt.size > 900) sentAt.delete(sentAt.keys().next().value)
    if (manual) videoTrack.requestFrame()
  }
  paint()
  const paintTimer = setInterval(paint, 1000 / fps)

  // the beeps
  let audioCtx = null, audioTrack = null, beepTimer = null
  const beepsAt = []
  if (withAudio) {
    const AC = window.AudioContext || window.webkitAudioContext
    audioCtx = new AC({ latencyHint: 'interactive' })
    const osc = audioCtx.createOscillator(); osc.type = 'sine'; osc.frequency.value = 1000
    const gain = audioCtx.createGain(); gain.gain.value = 0
    const dest = audioCtx.createMediaStreamDestination()
    osc.connect(gain); gain.connect(dest); osc.start()
    audioTrack = dest.stream.getAudioTracks()[0]
    const beep = () => {
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {})
      const when = audioCtx.currentTime + 0.03
      gain.gain.setValueAtTime(0.5, when); gain.gain.setValueAtTime(0, when + BEEP_MS / 1000)
      beepsAt.push(now() + 30)
    }
    beepTimer = setInterval(beep, BEEP_EVERY_MS)
    setTimeout(beep, 800)
  }

  return {
    videoTrack, audioTrack, beepsAt,
    sentAt: (n) => sentAt.get(n),
    framesSent: () => frameNo,
    hiddenMs: () => hiddenMs + (hiddenSince !== null ? now() - hiddenSince : 0),
    close() {
      clearInterval(paintTimer); clearInterval(beepTimer)
      document.removeEventListener('visibilitychange', onVisibility)
      try { videoTrack.stop() } catch { /* already stopped */ }
      try { audioTrack?.stop() } catch { /* already stopped */ }
      try { audioCtx?.close() } catch { /* already closed */ }
    },
  }
}

/* The receiving side. `sender` is the object above (for the send times). Call setVideoTrack / setAudioTrack when the provider hands over the incoming tracks. */
export function createReceiverMedia({ width, height, sender, onDelay }) {
  const cell = width / GRID.cols
  const barH = cell * GRID.rows
  const box = document.createElement('div')
  // Inside the viewport (tiny and nearly see-through), NOT far off screen: a browser does not paint a video that is off screen, and then only hands the page a frame or two a second.
  box.style.cssText = 'position:fixed;right:0;bottom:0;width:80px;height:45px;overflow:hidden;opacity:0.02;pointer-events:none;z-index:-1'
  const video = document.createElement('video')
  video.muted = true; video.playsInline = true; video.autoplay = true
  video.style.cssText = 'width:80px;height:45px'
  box.appendChild(video); document.body.appendChild(box)
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })

  const delays = [], audioDelays = []
  const seen = new Set()
  let first = null, last = null, firstFrameAt = null
  let presented = 0, unreadable = 0   // frames the video showed / of those, frames whose barcode could not be read
  let throttled = false
  let stopped = false, rvfcHandle = null, pollTimer = null

  function onFrame(at) {
    try {
      ctx.drawImage(video, 0, 0, width, height)
      presented += 1
      const n = decodeFrameCode(ctx.getImageData(0, 0, width, barH).data, width, cell)
      if (n === null) { unreadable += 1; return }
      if (seen.has(n)) return
      seen.add(n)
      if (first === null || n < first) first = n
      if (last === null || n > last) last = n
      if (firstFrameAt === null) firstFrameAt = at
      const sent = sender.sentAt(n)
      if (sent !== undefined) {
        const d = at - sent
        if (d > 0 && d < 30000) { delays.push(d); onDelay?.(d, at) }
      }
    } catch { /* a frame we could not read is just not counted */ }
  }
  function loop(at) {
    if (stopped) return
    onFrame(at)
    rvfcHandle = video.requestVideoFrameCallback(loop)
  }

  let audioCleanup = null
  return {
    firstFrameAt: () => firstFrameAt,
    markThrottled() { throttled = true },
    setVideoTrack(track) {
      video.srcObject = new MediaStream([track])
      video.play().catch(() => {})
      if (typeof video.requestVideoFrameCallback === 'function') rvfcHandle = video.requestVideoFrameCallback(loop)
      else pollTimer = setInterval(() => onFrame(now()), 33)
    },
    setAudioTrack(track) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext
        const ac = new AC()
        const stream = new MediaStream([track])
        // Chrome only feeds a remote stream into WebAudio when it is also attached to a media element; muted, so nobody hears the beeps
        const el = new Audio(); el.srcObject = stream; el.muted = true; el.play().catch(() => {})
        const src = ac.createMediaStreamSource(stream)
        const an = ac.createAnalyser(); an.fftSize = 512
        src.connect(an)
        const buf = new Float32Array(an.fftSize)
        let lastLoud = 0
        const timer = setInterval(() => {
          an.getFloatTimeDomainData(buf)
          let sum = 0
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i]
          const rms = Math.sqrt(sum / buf.length)
          const t = now()
          if (rms > 0.06) {
            if (t - lastLoud > 400) {   // the first loud reading after a quiet spell = the start of a beep
              const sent = [...sender.beepsAt].reverse().find((b) => b <= t)
              if (sent !== undefined && t - sent < BEEP_EVERY_MS) audioDelays.push(t - sent)
            }
            lastLoud = t
          }
        }, 10)
        audioCleanup = () => { clearInterval(timer); try { ac.close() } catch { /* closed */ } el.srcObject = null }
      } catch { /* no WebAudio: the sound delay stays blank */ }
    },
    result: () => ({ delays: [...delays], audioDelays: [...audioDelays], frames: { seen: seen.size, first, last, presented, unreadable, throttled } }),
    close() {
      stopped = true
      if (rvfcHandle !== null && video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(rvfcHandle)
      clearInterval(pollTimer); audioCleanup?.()
      video.srcObject = null; box.remove()
    },
  }
}
