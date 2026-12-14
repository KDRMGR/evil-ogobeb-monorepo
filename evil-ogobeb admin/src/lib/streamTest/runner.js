/* One Stream Test run against ONE provider: tokens -> the "host" joins and starts sending the synthetic picture and beeps -> the "viewer" joins -> wait for the first picture ->
   measure for `durationMs`, sampling the statistics once a second -> boil it down (stats.js buildMetrics). It never throws: a failed run comes back as { ok: false, error } with
   whatever was measured, so a provider that cannot even connect is a RESULT (a bad one), not a crash. Everything it touches is closed at the end, success or not.
   `deps` lets the tests swap the browser parts for fakes. */
import { createSenderMedia, createReceiverMedia } from './media.js'
import { buildMetrics } from './stats.js'

const withTimeout = (promise, ms, message) => {
  let timer
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms) })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

const safe = async (fn) => { try { return await fn() } catch { return null } }

export async function runProbe({
  adapter, getTokens, room, preset, durationMs = 30000, withAudio = true, onProgress = () => {}, signal,
  sampleEveryMs = 1000, pollMs = 250, connectTimeoutMs = 20000, firstFrameTimeoutMs = 15000, deps = {},
}) {
  const d = {
    createSenderMedia, createReceiverMedia,
    now: () => performance.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    ...deps,
  }
  const warnings = []
  const samples = []
  let senderMedia = null, receiverMedia = null, sender = null, receiver = null
  let senderConnectMs = null, viewerFirstFrameMs = null
  const stopIfAsked = () => { if (signal?.aborted) throw new Error('Stopped') }

  const finish = (ok, error) => {
    const got = receiverMedia ? receiverMedia.result() : { delays: [], audioDelays: [], frames: null }
    return {
      provider: adapter.id, ok, error: error || null, warnings, frames: got.frames,
      durationS: Math.round(durationMs / 1000), withVideo: true,
      metrics: buildMetrics({ senderConnectMs, viewerFirstFrameMs, delaySamples: got.delays, audioDelaySamples: got.audioDelays, samples, frames: got.frames }),
    }
  }

  try {
    stopIfAsked()
    onProgress({ phase: 'tokens' })
    const tokens = await getTokens(room)

    stopIfAsked()
    senderMedia = d.createSenderMedia({ width: preset.width, height: preset.height, fps: preset.fps, withAudio })
    receiverMedia = d.createReceiverMedia({ width: preset.width, height: preset.height, sender: senderMedia })

    onProgress({ phase: 'host' })
    const t1 = d.now()
    sender = await withTimeout(
      adapter.connectSender({ room, tokens: tokens.sender, preset, videoTrack: senderMedia.videoTrack, audioTrack: senderMedia.audioTrack }),
      connectTimeoutMs, `${adapter.label || adapter.id}: the host could not start in ${Math.round(connectTimeoutMs / 1000)} s`)
    senderConnectMs = d.now() - t1

    stopIfAsked()
    onProgress({ phase: 'viewer' })
    const t2 = d.now()
    receiver = await withTimeout(
      adapter.connectReceiver({ room, tokens: tokens.receiver, onVideoTrack: (t) => receiverMedia.setVideoTrack(t), onAudioTrack: (t) => receiverMedia.setAudioTrack(t) }),
      connectTimeoutMs, `${adapter.label || adapter.id}: the viewer could not join in ${Math.round(connectTimeoutMs / 1000)} s`)
    while (receiverMedia.firstFrameAt() === null && d.now() - t2 < firstFrameTimeoutMs) {
      stopIfAsked()
      await d.sleep(Math.min(50, pollMs))
    }
    if (receiverMedia.firstFrameAt() === null) throw new Error(`${adapter.label || adapter.id}: no picture reached the viewer within ${Math.round(firstFrameTimeoutMs / 1000)} s`)
    viewerFirstFrameMs = receiverMedia.firstFrameAt() - t2

    const t0 = d.now()
    let nextSample = t0 + sampleEveryMs
    while (d.now() - t0 < durationMs) {
      stopIfAsked()
      await d.sleep(pollMs)
      if (d.now() >= nextSample) {
        nextSample += sampleEveryMs
        const [s, r] = await Promise.all([safe(() => sender.stats()), safe(() => receiver.stats())])
        samples.push({ sender: s || {}, receiver: r || {} })
      }
      onProgress({ phase: 'measuring', elapsedMs: d.now() - t0, totalMs: durationMs, frames: receiverMedia.result().delays.length })
    }

    // A browser that draws the tab at a reduced rate (a hidden tab, a window behind another, a saver mode) hands the page only a few frames a second: the delays still rest on
    // the frames it did hand over, but "frames delivered" would read far too low, so it is left blank and the run says why.
    const measuredS = (d.now() - t0) / 1000
    const got = receiverMedia.result()
    const shownPerS = measuredS > 0 && got.frames ? (got.frames.presented ?? got.frames.seen) / measuredS : null
    if (shownPerS !== null && shownPerS < 0.7 * preset.fps) {
      receiverMedia.markThrottled?.()
      warnings.push(`The browser showed this page only ${Math.round(shownPerS * 10) / 10} pictures a second (the test sends ${preset.fps}): it is drawing this tab at a reduced rate. The delay figures rest on fewer frames, and "frames that reached the viewer" is not reported. Keep the tab in front and the window visible.`)
    }
    const out = finish(true)
    if (senderMedia.hiddenMs() > 1000) warnings.push(`The tab was hidden for ${Math.round(senderMedia.hiddenMs() / 1000)} s. Browsers slow hidden tabs, so this run is not reliable: keep it in front.`)
    if (out.metrics.delay_samples < 20) warnings.push('Very few frames were measured; the delay numbers are weak.')
    if (withAudio && out.metrics.audio_pulses_heard === 0) warnings.push('No beep was heard, so the sound delay is blank (the browser may not let the page listen to the incoming sound).')
    return out
  } catch (e) {
    return finish(false, e?.message || String(e))
  } finally {
    onProgress({ phase: 'closing' })
    await safe(() => receiver?.close())
    await safe(() => sender?.close())
    await safe(() => receiverMedia?.close())
    await safe(() => senderMedia?.close())
  }
}
