import test from 'node:test'
import assert from 'node:assert/strict'
import { runProbe } from './runner.js'

const preset = { id: 'low', width: 320, height: 240, fps: 15, kbps: 300 }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/* fakes for the browser parts, recording what was opened and closed */
function fakes({ hiddenMs = 0, delays = Array.from({ length: 60 }, (_, i) => 200 + i), audioDelays = [260, 270], firstFrameAfterMs = 20, presented } = {}) {
  const log = []
  const deps = {
    createSenderMedia: () => {
      log.push('sender-media')
      return { videoTrack: { id: 'v' }, audioTrack: { id: 'a' }, hiddenMs: () => hiddenMs, close: () => log.push('sender-media-closed') }
    },
    createReceiverMedia: () => {
      let at = null, throttled = false
      return {
        markThrottled: () => { throttled = true },
        setVideoTrack: () => { setTimeout(() => { at = performance.now() }, firstFrameAfterMs) },
        setAudioTrack: () => {},
        firstFrameAt: () => at,
        result: () => ({ delays, audioDelays, frames: { seen: 57, first: 1, last: 60, presented, throttled } }),
        close: () => log.push('receiver-media-closed'),
      }
    },
  }
  return { log, deps }
}

function adapter({ failSender, failReceiver, senderDelay = 0, noVideo = false, statsThrow = false, log } = {}) {
  return {
    id: 'fake', label: 'Fake',
    async connectSender() {
      if (senderDelay) await wait(senderDelay)
      if (failSender) throw new Error('boom: token expired')
      return {
        stats: async () => { if (statsThrow) throw new Error('stats broke'); return { rttMs: 40, jitterMs: 2, sendKbps: 300 } },
        close: async () => log?.push('sender-closed'),
      }
    },
    async connectReceiver({ onVideoTrack, onAudioTrack }) {
      if (failReceiver) throw new Error('viewer refused')
      if (!noVideo) { onVideoTrack({ kind: 'video' }); onAudioTrack({ kind: 'audio' }) }
      return {
        stats: async () => ({ recvKbps: 280, recvFps: 14.8, lossPct: 0.4, jitterMs: 5, freezeCount: 0, rttMs: 44, sdkDelayMs: null }),
        close: async () => log?.push('receiver-closed'),
      }
    },
  }
}

const base = (extra) => ({ room: 'probe-test1234', preset, durationMs: 260, sampleEveryMs: 60, pollMs: 20, connectTimeoutMs: 300, firstFrameTimeoutMs: 300, getTokens: async () => ({ sender: {}, receiver: {} }), ...extra })

test('a good run: phases in order, metrics filled, no warnings, everything closed', async () => {
  const { log, deps } = fakes()
  const phases = []
  const res = await runProbe(base({ adapter: adapter({ log }), deps, onProgress: (p) => { if (phases.at(-1) !== p.phase) phases.push(p.phase) } }))
  assert.equal(res.ok, true)
  assert.equal(res.error, null)
  assert.equal(res.provider, 'fake')
  assert.deepEqual(phases, ['tokens', 'host', 'viewer', 'measuring', 'closing'])
  assert.equal(res.metrics.delay_p50_ms, 230)
  assert.equal(res.metrics.audio_delay_p50_ms, 265)
  assert.equal(res.metrics.rtt_ms, 42)
  assert.equal(res.metrics.loss_pct, 0.4)
  assert.equal(res.metrics.recv_fps, 14.8)
  assert.equal(res.metrics.frames_delivered_pct, 95)
  assert.ok(res.metrics.sender_connect_ms >= 0 && res.metrics.sender_connect_ms < 200)
  assert.ok(res.metrics.viewer_first_frame_ms >= 15, 'about the 20 ms the fake took to show a picture')
  assert.deepEqual(res.warnings, [])
  assert.deepEqual(log.filter((x) => x.endsWith('closed')).sort(), ['receiver-closed', 'receiver-media-closed', 'sender-closed', 'sender-media-closed'])
})

test('a token failure is a result, and no media was ever opened', async () => {
  const { log, deps } = fakes()
  const res = await runProbe(base({ adapter: adapter({ log }), deps, getTokens: async () => { throw new Error('agora-token: nope') } }))
  assert.equal(res.ok, false)
  assert.match(res.error, /agora-token: nope/)
  assert.equal(res.metrics.delay_p50_ms, null)
  assert.deepEqual(log, [])
})

test('a host that cannot join is a failed run with its reason, and the half-opened media is closed', async () => {
  const { log, deps } = fakes()
  const res = await runProbe(base({ adapter: adapter({ failSender: true, log }), deps }))
  assert.equal(res.ok, false)
  assert.match(res.error, /boom: token expired/)
  assert.ok(log.includes('sender-media-closed'))
})

test('a host that takes too long times out with a clear message', async () => {
  const { log, deps } = fakes()
  const res = await runProbe(base({ adapter: adapter({ senderDelay: 400, log }), deps, connectTimeoutMs: 80 }))
  assert.equal(res.ok, false)
  assert.match(res.error, /Fake: the host could not start in \d+ s/)
})

test('a viewer that never gets a picture fails after the wait, and says so', async () => {
  const { log, deps } = fakes()
  const res = await runProbe(base({ adapter: adapter({ noVideo: true, log }), deps, firstFrameTimeoutMs: 120 }))
  assert.equal(res.ok, false)
  assert.match(res.error, /no picture reached the viewer/)
  assert.ok(log.includes('sender-closed') && log.includes('receiver-closed'), 'both ends closed')
})

test('a viewer that is refused is a failed run; the host is still closed', async () => {
  const { log, deps } = fakes()
  const res = await runProbe(base({ adapter: adapter({ failReceiver: true, log }), deps }))
  assert.equal(res.ok, false)
  assert.match(res.error, /viewer refused/)
  assert.ok(log.includes('sender-closed'))
})

test('Stop ends the run early as "Stopped" and closes everything', async () => {
  const { log, deps } = fakes()
  const ctl = new AbortController()
  setTimeout(() => ctl.abort(), 120)
  const t0 = performance.now()
  const res = await runProbe(base({ adapter: adapter({ log }), deps, durationMs: 5000, signal: ctl.signal }))
  assert.ok(performance.now() - t0 < 1500, 'did not run the full 5 s')
  assert.equal(res.ok, false)
  assert.equal(res.error, 'Stopped')
  assert.ok(log.includes('sender-closed') && log.includes('receiver-closed') && log.includes('sender-media-closed'))
})

test('a stats call that throws does not end the run; those samples are just blank', async () => {
  const { deps } = fakes()
  const res = await runProbe(base({ adapter: adapter({ statsThrow: true }), deps }))
  assert.equal(res.ok, true)
  assert.equal(res.metrics.recv_fps, 14.8, 'the viewer side still reported')
  assert.equal(res.metrics.send_kbps, null, 'the sender side threw')
})

test('warnings: a hidden tab, too few frames, no beep', async () => {
  const { deps } = fakes({ hiddenMs: 4500, delays: [200, 210], audioDelays: [] })
  const res = await runProbe(base({ adapter: adapter(), deps }))
  assert.equal(res.ok, true)
  assert.equal(res.warnings.length, 3)
  assert.match(res.warnings[0], /hidden for 5 s/)
  assert.match(res.warnings.join(' '), /Very few frames/)
  assert.match(res.warnings.join(' '), /No beep was heard/)
})

test('with the sound switched off, a missing beep is not a warning', async () => {
  const { deps } = fakes({ audioDelays: [] })
  const res = await runProbe(base({ adapter: adapter(), deps, withAudio: false }))
  assert.equal(res.warnings.length, 0)
})

test('a browser that draws the tab slowly: a warning, and "frames delivered" is left blank (it would read far too low)', async () => {
  const { deps } = fakes({ presented: 2 })   // 2 pictures in about a quarter of a second = 8 a second, the test sends 15
  const res = await runProbe(base({ adapter: adapter(), deps }))
  assert.equal(res.ok, true)
  assert.equal(res.metrics.frames_delivered_pct, null)
  assert.match(res.warnings.join(' '), /showed this page only [\d.]+ pictures a second \(the test sends 15\)/)
  assert.equal(res.metrics.delay_p50_ms, 230, 'the delays still stand')
})

test('a browser that draws every frame: no such warning, frames delivered reported', async () => {
  const { deps } = fakes({ presented: 57 })
  const res = await runProbe(base({ adapter: adapter(), deps }))
  assert.doesNotMatch(res.warnings.join(' '), /pictures a second/)
  assert.equal(res.metrics.frames_delivered_pct, 95)
})
