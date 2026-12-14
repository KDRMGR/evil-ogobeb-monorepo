/* Numbers for the Stream Test: summaries, the metric list with its "good / ok / poor" guidance, and the side-by-side comparison. Pure functions (tested in stats.test.js).
   The thresholds are OUR guidance for a live room (talking to a host, gifts and PK reacting to what you see), not an industry standard: the page says so. */

const finite = (v) => typeof v === 'number' && Number.isFinite(v)

/* p in 0..100 over the finite numbers of `values`, linear between neighbours; null when there are none. */
export function percentile(values, p) {
  const xs = (values || []).filter(finite).sort((a, b) => a - b)
  if (xs.length === 0) return null
  if (xs.length === 1) return xs[0]
  const pos = (Math.min(100, Math.max(0, p)) / 100) * (xs.length - 1)
  const lo = Math.floor(pos), hi = Math.ceil(pos)
  return xs[lo] + (xs[hi] - xs[lo]) * (pos - lo)
}

export function median(values) { return percentile(values, 50) }

export function summarize(values) {
  const xs = (values || []).filter(finite)
  if (xs.length === 0) return null
  return { n: xs.length, min: Math.min(...xs), p50: percentile(xs, 50), p95: percentile(xs, 95), max: Math.max(...xs), mean: xs.reduce((a, b) => a + b, 0) / xs.length }
}

const round = (v, digits = 0) => (finite(v) ? Math.round(v * 10 ** digits) / 10 ** digits : null)

/* One row per measurement. better: which direction wins. good / ok: the edges of the guidance (lower-better: <= good is good, <= ok is ok, else poor; higher-better: mirrored).
   tolAbs / tolRel: two providers closer than this are a tie. */
export const METRICS = [
  { key: 'viewer_first_frame_ms', label: 'Viewer: time to first picture', unit: 'ms', better: 'lower', good: 3000, ok: 6000, tolAbs: 300, tolRel: 0.15, hint: 'A viewer taps a live and waits for the picture.' },
  { key: 'sender_connect_ms', label: 'Host: time to go live', unit: 'ms', better: 'lower', good: 3000, ok: 6000, tolAbs: 300, tolRel: 0.15, hint: 'Join the server and start sending.' },
  { key: 'delay_p50_ms', label: 'Picture delay, typical', unit: 'ms', better: 'lower', good: 1000, ok: 2000, tolAbs: 40, tolRel: 0.1, hint: 'From the host sending a frame to the viewer seeing it (accurate to about one frame, 50 ms).' },
  { key: 'delay_p95_ms', label: 'Picture delay, worst 5%', unit: 'ms', better: 'lower', good: 1500, ok: 3000, tolAbs: 60, tolRel: 0.15, hint: 'The slow frames: what a viewer feels as lag spikes.' },
  { key: 'audio_delay_p50_ms', label: 'Sound delay, typical', unit: 'ms', better: 'lower', good: 1000, ok: 2000, tolAbs: 40, tolRel: 0.1, hint: 'A beep sent by the host and heard by the viewer. Blank when the browser does not let the page listen.' },
  { key: 'rtt_ms', label: 'Round trip to the server', unit: 'ms', better: 'lower', good: 100, ok: 250, tolAbs: 10, tolRel: 0.1, hint: 'How far the nearest server is, as the network sees it.' },
  { key: 'jitter_ms', label: 'Jitter', unit: 'ms', better: 'lower', good: 20, ok: 50, tolAbs: 3, tolRel: 0.2, hint: 'How unevenly packets arrive; high jitter sounds choppy.' },
  { key: 'loss_pct', label: 'Packets lost', unit: '%', better: 'lower', good: 1, ok: 3, tolAbs: 0.3, tolRel: 0.25, hint: 'Lost packets show as frozen or blocky picture and cut-up sound.' },
  { key: 'frames_delivered_pct', label: 'Frames that reached the viewer', unit: '%', better: 'higher', good: 98, ok: 90, tolAbs: 1, tolRel: 0.01, hint: 'Of the frames sent between the first and last one the viewer saw.' },
  { key: 'freeze_count', label: 'Freezes at the viewer', unit: '', better: 'lower', good: 0, ok: 2, tolAbs: 0, tolRel: 0, hint: 'Times the picture stopped.' },
  { key: 'recv_fps', label: 'Frame rate at the viewer', unit: 'fps', better: 'higher', tolAbs: 1, tolRel: 0.05, hint: 'The test sends a fixed rate; less than that means frames were dropped.' },
  { key: 'recv_kbps', label: 'Video received', unit: 'kbps', better: 'higher', tolAbs: 20, tolRel: 0.1, hint: 'Less is not worse by itself (the test picture is simple); a big difference means a different quality choice.' },
]
export const METRIC_BY_KEY = Object.fromEntries(METRICS.map((m) => [m.key, m]))

/* 'good' | 'ok' | 'poor', or null when the metric has no guidance or there is no value. */
export function rate(key, value) {
  const m = METRIC_BY_KEY[key]
  if (!m || m.good === undefined || !finite(value)) return null
  if (m.better === 'lower') return value <= m.good ? 'good' : value <= m.ok ? 'ok' : 'poor'
  return value >= m.good ? 'good' : value >= m.ok ? 'ok' : 'poor'
}

/* Who wins one metric: 'a', 'b', 'tie' (closer than the metric's tolerance), or null when either has no value. */
export function compareMetric(key, a, b) {
  const m = METRIC_BY_KEY[key]
  if (!m || !finite(a) || !finite(b)) return null
  const tol = Math.max(m.tolAbs ?? 0, Math.max(Math.abs(a), Math.abs(b)) * (m.tolRel ?? 0))
  if (Math.abs(a - b) <= tol) return 'tie'
  const aBetter = m.better === 'lower' ? a < b : a > b
  return aBetter ? 'a' : 'b'
}

/* Several rounds of the same provider (A B A B ...) into one number per metric: the median of the rounds that produced a value. */
export function mergeRuns(runs) {
  const out = {}
  for (const m of METRICS) {
    const v = median(runs.filter((r) => r && r.ok && r.metrics).map((r) => r.metrics[m.key]))
    out[m.key] = v === null ? null : round(v, m.unit === '%' || m.key === 'jitter_ms' ? 1 : 0)
  }
  return out
}

/* The score line of a comparison: how many metrics each provider wins (ties and blanks count for nobody). */
export function tally(a, b) {
  let wa = 0, wb = 0, ties = 0
  for (const m of METRICS) {
    const r = compareMetric(m.key, a?.[m.key], b?.[m.key])
    if (r === 'a') wa++
    else if (r === 'b') wb++
    else if (r === 'tie') ties++
  }
  return { a: wa, b: wb, ties }
}

/* Everything the runner collected in one run, boiled down to the metric object that is shown and saved.
   delaySamples: picture delays (ms), one per frame the viewer decoded. audioDelaySamples: beep delays (ms).
   samples: one per second, { sender: {rttMs, jitterMs, sendKbps}, receiver: {recvKbps, recvFps, lossPct, jitterMs, freezeCount, rttMs, sdkDelayMs} }.
   frames: { seen: number of different frame numbers the viewer decoded, first, last: the lowest and highest number seen }. */
export function buildMetrics({ senderConnectMs, viewerFirstFrameMs, delaySamples = [], audioDelaySamples = [], samples = [], frames = null }) {
  const col = (side, k) => samples.map((s) => s?.[side]?.[k]).filter(finite)
  const delay = summarize(delaySamples)
  const audio = summarize(audioDelaySamples)
  const lastLoss = col('receiver', 'lossPct').at(-1)
  const lastFreeze = col('receiver', 'freezeCount').at(-1)
  const rtt = median([...col('sender', 'rttMs'), ...col('receiver', 'rttMs')])
  const jitter = median(col('receiver', 'jitterMs').length ? col('receiver', 'jitterMs') : col('sender', 'jitterMs'))
  // a browser that drew the tab at a reduced rate shows only a few of the frames that arrived: then the share of frames seen says nothing about the network
  const span = frames && !frames.throttled && finite(frames.first) && finite(frames.last) ? frames.last - frames.first + 1 : 0
  return {
    sender_connect_ms: round(senderConnectMs),
    viewer_first_frame_ms: round(viewerFirstFrameMs),
    delay_p50_ms: delay ? round(delay.p50) : null,
    delay_p95_ms: delay ? round(delay.p95) : null,
    delay_max_ms: delay ? round(delay.max) : null,
    delay_samples: delay ? delay.n : 0,
    audio_delay_p50_ms: audio ? round(audio.p50) : null,
    audio_pulses_heard: audio ? audio.n : 0,
    rtt_ms: round(rtt),
    jitter_ms: round(jitter, 1),
    loss_pct: finite(lastLoss) ? round(lastLoss, 2) : null,
    frames_delivered_pct: span > 0 ? round(Math.min(100, (frames.seen / span) * 100), 1) : null,
    freeze_count: finite(lastFreeze) ? lastFreeze : null,
    recv_fps: round(median(col('receiver', 'recvFps')), 1),
    recv_kbps: round(median(col('receiver', 'recvKbps'))),
    send_kbps: round(median(col('sender', 'sendKbps'))),
    sdk_delay_ms: round(median(col('receiver', 'sdkDelayMs'))),
  }
}

/* Saved rows (one per provider per round, as the table keeps them) into one entry per test session (batch_id): who, when, where, and one merged set of numbers per provider.
   Newest session first. A session with no working run for a provider keeps that provider's numbers as null and its errors in `errors`. */
export function groupBatches(rows) {
  const by = new Map()
  for (const r of rows || []) {
    if (!by.has(r.batch_id)) by.set(r.batch_id, { batchId: r.batch_id, at: r.created_at, who: r.creator?.name || null, createdBy: r.created_by || null, label: r.label || '', network: r.network_type || '', runs: { agora: [], livekit: [] } })
    const b = by.get(r.batch_id)
    if (r.created_at > b.at) b.at = r.created_at
    ;(b.runs[r.provider] || (b.runs[r.provider] = [])).push(r)
  }
  const out = []
  for (const b of by.values()) {
    const a = mergeRuns(b.runs.agora), l = mergeRuns(b.runs.livekit)
    out.push({
      ...b,
      rounds: Math.max(b.runs.agora.length, b.runs.livekit.length),
      agora: a, livekit: l,
      tally: tally(a, l),
      errors: [...b.runs.agora, ...b.runs.livekit].filter((r) => !r.ok && r.error).map((r) => `${r.provider === 'agora' ? 'Agora' : 'MS cloud'}: ${r.error}`),
    })
  }
  return out.sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0))
}
