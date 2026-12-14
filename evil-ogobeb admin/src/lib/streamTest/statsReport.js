/* Reads the browser's raw WebRTC statistics (an RTCStatsReport: a Map of id -> stat object) into the few numbers the Stream Test shows. Both providers' web SDKs sit on the same
   browser WebRTC, so ONE reader gives both the same yardstick for the parts that come from the browser (round trip, jitter, loss, bitrate, freezes). Pure (tested with plain Maps). */

const finite = (v) => typeof v === 'number' && Number.isFinite(v)
const ms = (seconds) => (finite(seconds) ? seconds * 1000 : null)

function each(report, fn) {
  if (!report) return
  if (typeof report.forEach === 'function') report.forEach((v) => fn(v))
  else for (const v of Object.values(report)) fn(v)
}

const kindOf = (s) => s.kind || s.mediaType

/* The round trip of the connection the media really uses: the selected (or succeeded and nominated) candidate pair. */
function pairRttMs(report) {
  let best = null
  each(report, (s) => {
    if (s.type !== 'candidate-pair' || !finite(s.currentRoundTripTime)) return
    if (s.selected || s.nominated || s.state === 'succeeded') best = s.currentRoundTripTime
  })
  return ms(best)
}

/* What a SENDER's report says about the video it sends and how the far end received it. */
export function readSenderReport(report) {
  const out = { bytesSent: null, packetsSent: null, framesSent: null, fps: null, rttMs: pairRttMs(report), jitterMs: null, packetsLost: null, limited: null }
  each(report, (s) => {
    if (s.type === 'outbound-rtp' && kindOf(s) === 'video') {
      out.bytesSent = (out.bytesSent || 0) + (s.bytesSent || 0)
      out.packetsSent = (out.packetsSent || 0) + (s.packetsSent || 0)
      out.framesSent = (out.framesSent || 0) + (s.framesSent || 0)
      if (finite(s.framesPerSecond)) out.fps = Math.max(out.fps || 0, s.framesPerSecond)
      if (s.qualityLimitationReason && s.qualityLimitationReason !== 'none') out.limited = s.qualityLimitationReason
    }
    if (s.type === 'remote-inbound-rtp' && kindOf(s) === 'video') {
      if (finite(s.jitter)) out.jitterMs = ms(s.jitter)
      if (finite(s.packetsLost)) out.packetsLost = s.packetsLost
      if (out.rttMs === null && finite(s.roundTripTime)) out.rttMs = ms(s.roundTripTime)
    }
  })
  return out
}

/* What a RECEIVER's report says about the video it gets. */
export function readReceiverReport(report) {
  const out = { bytesReceived: null, packetsReceived: null, packetsLost: null, framesDecoded: null, fps: null, jitterMs: null, freezeCount: null, jitterBufferMs: null, rttMs: pairRttMs(report) }
  each(report, (s) => {
    if (s.type !== 'inbound-rtp' || kindOf(s) !== 'video') return
    out.bytesReceived = (out.bytesReceived || 0) + (s.bytesReceived || 0)
    out.packetsReceived = (out.packetsReceived || 0) + (s.packetsReceived || 0)
    if (finite(s.packetsLost)) out.packetsLost = (out.packetsLost || 0) + Math.max(0, s.packetsLost)   // can dip below 0 with duplicates
    out.framesDecoded = (out.framesDecoded || 0) + (s.framesDecoded || 0)
    if (finite(s.framesPerSecond)) out.fps = Math.max(out.fps || 0, s.framesPerSecond)
    if (finite(s.jitter)) out.jitterMs = ms(s.jitter)
    if (finite(s.freezeCount)) out.freezeCount = (out.freezeCount || 0) + s.freezeCount
    if (finite(s.jitterBufferDelay) && s.jitterBufferEmittedCount > 0) out.jitterBufferMs = ms(s.jitterBufferDelay / s.jitterBufferEmittedCount)
  })
  return out
}

/* kbps between two readings `dtMs` apart (null when it cannot be told). */
export function kbps(prevBytes, curBytes, dtMs) {
  if (!finite(prevBytes) || !finite(curBytes) || !(dtMs > 0) || curBytes < prevBytes) return null
  return ((curBytes - prevBytes) * 8) / dtMs
}

/* Percent of packets lost out of all that should have arrived. */
export function lossPct(received, lost) {
  if (!finite(received) || !finite(lost)) return null
  const total = received + lost
  return total > 0 ? (lost / total) * 100 : 0
}
