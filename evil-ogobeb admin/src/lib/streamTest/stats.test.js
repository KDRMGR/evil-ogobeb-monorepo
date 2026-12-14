import test from 'node:test'
import assert from 'node:assert/strict'
import { percentile, median, summarize, rate, compareMetric, mergeRuns, tally, buildMetrics, METRICS } from './stats.js'
import { readSenderReport, readReceiverReport, kbps, lossPct } from './statsReport.js'

test('percentile: linear between neighbours, ignores junk, null when empty', () => {
  assert.equal(percentile([], 50), null)
  assert.equal(percentile([NaN, undefined, null, Infinity], 50), null)
  assert.equal(percentile([7], 95), 7)
  assert.equal(percentile([10, 20, 30, 40], 50), 25)
  assert.equal(percentile([40, 10, 30, 20], 50), 25, 'order does not matter')
  assert.equal(percentile([1, 2, 3, 4, 5], 0), 1)
  assert.equal(percentile([1, 2, 3, 4, 5], 100), 5)
  assert.equal(percentile([1, 2, 3, 4, 5], 250), 5, 'p is clamped')
  assert.equal(percentile([0, 100], 95), 95)
  assert.equal(median([3, 1, 2]), 2)
})

test('summarize', () => {
  assert.equal(summarize([]), null)
  const s = summarize([100, 200, 300, NaN])
  assert.deepEqual({ n: s.n, min: s.min, max: s.max, p50: s.p50, mean: s.mean }, { n: 3, min: 100, max: 300, p50: 200, mean: 200 })
})

test('rate: lower-is-better and higher-is-better edges, no guidance = null', () => {
  assert.equal(rate('delay_p50_ms', 400), 'good')
  assert.equal(rate('delay_p50_ms', 1000), 'good')
  assert.equal(rate('delay_p50_ms', 1001), 'ok')
  assert.equal(rate('delay_p50_ms', 2000), 'ok')
  assert.equal(rate('delay_p50_ms', 2001), 'poor')
  assert.equal(rate('frames_delivered_pct', 99), 'good')
  assert.equal(rate('frames_delivered_pct', 95), 'ok')
  assert.equal(rate('frames_delivered_pct', 80), 'poor')
  assert.equal(rate('freeze_count', 0), 'good')
  assert.equal(rate('freeze_count', 3), 'poor')
  assert.equal(rate('recv_fps', 15), null, 'no guidance for frame rate')
  assert.equal(rate('nonsense', 1), null)
  assert.equal(rate('delay_p50_ms', null), null)
})

test('compareMetric: the better one wins, a close one is a tie, a blank is nobody', () => {
  assert.equal(compareMetric('delay_p50_ms', 300, 900), 'a')
  assert.equal(compareMetric('delay_p50_ms', 900, 300), 'b')
  assert.equal(compareMetric('delay_p50_ms', 300, 320), 'tie', 'within 40 ms')
  assert.equal(compareMetric('delay_p50_ms', 1000, 1090), 'tie', 'within 10 percent')
  assert.equal(compareMetric('delay_p50_ms', 1000, 1200), 'a')
  assert.equal(compareMetric('frames_delivered_pct', 99, 90), 'a', 'higher wins')
  assert.equal(compareMetric('frames_delivered_pct', 90, 99), 'b')
  assert.equal(compareMetric('freeze_count', 0, 1), 'a', 'no tolerance on a count')
  assert.equal(compareMetric('freeze_count', 2, 2), 'tie')
  assert.equal(compareMetric('delay_p50_ms', null, 300), null)
  assert.equal(compareMetric('delay_p50_ms', 300, undefined), null)
  assert.equal(compareMetric('nonsense', 1, 2), null)
})

test('mergeRuns: the median of the rounds that worked, failed rounds left out, blanks stay blank', () => {
  const runs = [
    { ok: true, metrics: { delay_p50_ms: 300, rtt_ms: 40 } },
    { ok: true, metrics: { delay_p50_ms: 500, rtt_ms: 60 } },
    { ok: true, metrics: { delay_p50_ms: 400 } },
    { ok: false, metrics: { delay_p50_ms: 1 } },
  ]
  const m = mergeRuns(runs)
  assert.equal(m.delay_p50_ms, 400)
  assert.equal(m.rtt_ms, 50)
  assert.equal(m.audio_delay_p50_ms, null)
  assert.deepEqual(Object.keys(m).sort(), METRICS.map((x) => x.key).sort())
  assert.equal(mergeRuns([]).delay_p50_ms, null)
})

test('tally counts the wins of each side; ties and blanks count for nobody', () => {
  const a = { delay_p50_ms: 300, rtt_ms: 40, loss_pct: 0.1, freeze_count: 0 }
  const b = { delay_p50_ms: 900, rtt_ms: 41, loss_pct: 2, freeze_count: 0 }
  assert.deepEqual(tally(a, b), { a: 2, b: 0, ties: 2 })
  assert.deepEqual(tally(b, a), { a: 0, b: 2, ties: 2 })
  assert.deepEqual(tally({}, {}), { a: 0, b: 0, ties: 0 })
})

test('buildMetrics: one run boiled down', () => {
  const delaySamples = Array.from({ length: 100 }, (_, i) => 200 + i)   // 200..299
  const samples = [1, 2, 3].map((i) => ({
    sender: { rttMs: 40 + i, jitterMs: 2, sendKbps: 500 },
    receiver: { recvKbps: 480, recvFps: 14.5, lossPct: i === 3 ? 0.5 : 0, jitterMs: 6, freezeCount: i === 3 ? 1 : 0, rttMs: 42, sdkDelayMs: 150 },
  }))
  const m = buildMetrics({ senderConnectMs: 812.4, viewerFirstFrameMs: 1530.7, delaySamples, audioDelaySamples: [250, 260, 270], samples, frames: { seen: 95, first: 10, last: 109 } })
  assert.equal(m.sender_connect_ms, 812)
  assert.equal(m.viewer_first_frame_ms, 1531)
  assert.equal(m.delay_p50_ms, 250)   // median of 200..299 = 249.5 -> 250
  assert.equal(m.delay_p95_ms, 294)   // position 0.95 x 99 = 94.05 -> 294.05
  assert.equal(m.delay_max_ms, 299)
  assert.equal(m.delay_samples, 100)
  assert.equal(m.audio_delay_p50_ms, 260)
  assert.equal(m.audio_pulses_heard, 3)
  assert.equal(m.rtt_ms, 42)
  assert.equal(m.jitter_ms, 6)
  assert.equal(m.loss_pct, 0.5, 'the LAST reading: it is cumulative')
  assert.equal(m.frames_delivered_pct, 95)
  assert.equal(m.freeze_count, 1)
  assert.equal(m.recv_fps, 14.5)
  assert.equal(m.recv_kbps, 480)
  assert.equal(m.send_kbps, 500)
  assert.equal(m.sdk_delay_ms, 150)
})

test('buildMetrics: a run that got nothing through says null, not 0 or NaN', () => {
  const m = buildMetrics({ senderConnectMs: 900, viewerFirstFrameMs: null })
  for (const k of ['viewer_first_frame_ms', 'delay_p50_ms', 'delay_p95_ms', 'audio_delay_p50_ms', 'rtt_ms', 'jitter_ms', 'loss_pct', 'frames_delivered_pct', 'freeze_count', 'recv_fps', 'recv_kbps', 'sdk_delay_ms']) {
    assert.equal(m[k], null, k)
  }
  assert.equal(m.delay_samples, 0)
  assert.equal(m.audio_pulses_heard, 0)
  assert.equal(m.sender_connect_ms, 900)
})

test('buildMetrics: frames delivered is never over 100 and needs a span', () => {
  assert.equal(buildMetrics({ frames: { seen: 120, first: 1, last: 100 } }).frames_delivered_pct, 100)
  assert.equal(buildMetrics({ frames: { seen: 0, first: null, last: null } }).frames_delivered_pct, null)
  assert.equal(buildMetrics({ frames: null }).frames_delivered_pct, null)
  assert.equal(buildMetrics({ frames: { seen: 20, first: 1, last: 200, throttled: true } }).frames_delivered_pct, null, 'a slow-drawn tab says nothing about the network')
})

/* ---- the browser's own report ---- */
const report = (...stats) => new Map(stats.map((s, i) => [`id${i}`, s]))

test('readSenderReport: bytes and fps from outbound, jitter / loss / rtt from what the far end said', () => {
  const r = readSenderReport(report(
    { type: 'outbound-rtp', kind: 'video', bytesSent: 1000, packetsSent: 10, framesSent: 30, framesPerSecond: 15, qualityLimitationReason: 'bandwidth' },
    { type: 'outbound-rtp', kind: 'audio', bytesSent: 999, packetsSent: 99 },
    { type: 'remote-inbound-rtp', kind: 'video', jitter: 0.004, packetsLost: 3, roundTripTime: 0.05 },
    { type: 'candidate-pair', state: 'succeeded', nominated: true, currentRoundTripTime: 0.041 },
  ))
  assert.equal(r.bytesSent, 1000)
  assert.equal(r.packetsSent, 10)
  assert.equal(r.fps, 15)
  assert.equal(r.limited, 'bandwidth')
  assert.equal(r.jitterMs, 4)
  assert.equal(r.packetsLost, 3)
  assert.equal(r.rttMs, 41, 'the selected pair wins over the remote report')
})

test('readSenderReport: the remote round trip is the fallback, an empty report is all null', () => {
  assert.equal(readSenderReport(report({ type: 'remote-inbound-rtp', kind: 'video', roundTripTime: 0.05 })).rttMs, 50)
  const e = readSenderReport(new Map())
  assert.deepEqual(Object.values(e).filter((v) => v !== null), [])
  assert.doesNotThrow(() => readSenderReport(null))
  assert.doesNotThrow(() => readSenderReport(undefined))
})

test('readReceiverReport: inbound video only, with the jitter buffer in ms', () => {
  const r = readReceiverReport(report(
    { type: 'inbound-rtp', kind: 'video', bytesReceived: 5000, packetsReceived: 100, packetsLost: 2, framesDecoded: 90, framesPerSecond: 14, jitter: 0.012, freezeCount: 1, jitterBufferDelay: 3, jitterBufferEmittedCount: 30 },
    { type: 'inbound-rtp', kind: 'audio', bytesReceived: 7, packetsReceived: 7, packetsLost: 7 },
    { type: 'candidate-pair', selected: true, currentRoundTripTime: 0.07 },
  ))
  assert.equal(r.bytesReceived, 5000)
  assert.equal(r.packetsLost, 2)
  assert.equal(r.framesDecoded, 90)
  assert.equal(r.fps, 14)
  assert.equal(r.jitterMs, 12)
  assert.equal(r.freezeCount, 1)
  assert.equal(r.jitterBufferMs, 100)
  assert.equal(r.rttMs, 70)
})

test('readReceiverReport: a negative packetsLost (duplicates) counts as 0; old browsers use mediaType', () => {
  const r = readReceiverReport(report({ type: 'inbound-rtp', mediaType: 'video', bytesReceived: 1, packetsReceived: 1, packetsLost: -4 }))
  assert.equal(r.packetsLost, 0)
  assert.equal(r.bytesReceived, 1)
})

test('readers also take a plain object of stats', () => {
  assert.equal(readSenderReport({ a: { type: 'outbound-rtp', kind: 'video', bytesSent: 5 } }).bytesSent, 5)
})

test('kbps and lossPct', () => {
  assert.equal(kbps(0, 125000, 1000), 1000)
  assert.equal(kbps(100, 50, 1000), null, 'a counter that went backwards (a reconnect)')
  assert.equal(kbps(0, 100, 0), null)
  assert.equal(kbps(null, 100, 1000), null)
  assert.equal(lossPct(98, 2), 2)
  assert.equal(lossPct(0, 0), 0)
  assert.equal(lossPct(null, 1), null)
})

import { groupBatches } from './stats.js'

test('groupBatches: one entry per session, newest first, merged per provider, errors kept', () => {
  const row = (batch, provider, at, ok, metrics, extra = {}) => ({ batch_id: batch, provider, created_at: at, ok, error: ok ? null : 'timeout', metrics, label: 'Mumbai wifi', network_type: '4g', created_by: 'u1', creator: { name: 'Riya' }, ...extra })
  const rows = [
    row('b1', 'agora', '2026-11-11T10:00:00Z', true, { delay_p50_ms: 300, rtt_ms: 40 }),
    row('b1', 'livekit', '2026-11-11T10:01:00Z', true, { delay_p50_ms: 900, rtt_ms: 41 }),
    row('b1', 'agora', '2026-11-11T10:02:00Z', true, { delay_p50_ms: 500, rtt_ms: 60 }),
    row('b2', 'agora', '2026-11-12T08:00:00Z', true, { delay_p50_ms: 350 }, { label: '', network_type: null, creator: null }),
    row('b2', 'livekit', '2026-11-12T08:01:00Z', false, {}),
  ]
  const g = groupBatches(rows)
  assert.deepEqual(g.map((b) => b.batchId), ['b2', 'b1'], 'newest first')
  const b1 = g[1]
  assert.equal(b1.who, 'Riya')
  assert.equal(b1.label, 'Mumbai wifi')
  assert.equal(b1.at, '2026-11-11T10:02:00Z', 'the latest row of the session')
  assert.equal(b1.rounds, 2)
  assert.equal(b1.agora.delay_p50_ms, 400, 'median of 300 and 500')
  assert.equal(b1.livekit.delay_p50_ms, 900)
  assert.equal(b1.tally.a >= 1, true)
  assert.deepEqual(b1.errors, [])
  const b2 = g[0]
  assert.equal(b2.who, null)
  assert.equal(b2.livekit.delay_p50_ms, null, 'its only run failed')
  assert.deepEqual(b2.errors, ['MS cloud: timeout'])
  assert.deepEqual(groupBatches([]), [])
  assert.deepEqual(groupBatches(null), [])
})
