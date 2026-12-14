import { useEffect, useMemo, useRef, useState } from 'react'
import { PageHeader, Card, Button, Badge, ConfirmDialog, useToast } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import { useAsyncData } from '../lib/useAsync.js'
import { AsyncView } from './_templates.jsx'
import { ADAPTERS } from '../lib/streamTest/adapters.js'
import { PRESETS } from '../lib/streamTest/media.js'
import { runProbe } from '../lib/streamTest/runner.js'
import { fetchAgoraTokens, fetchLivekitTokens, newProbeRoom } from '../lib/streamTest/tokens.js'
import { mscLabel } from '../lib/livekitServer.js'
import { METRICS, compareMetric, groupBatches, mergeRuns, rate, tally } from '../lib/streamTest/stats.js'
import { RUNS_NOT_INSTALLED, deleteBatch, listRuns, saveRuns } from '../lib/streamTest/runsApi.js'

/* Super Admin / Master (Live Monitor permission) -> Stream Test. The same synthetic test, run one after the other against Agora and MS cloud (LiveKit), from THIS browser:
   one tab is the host (sends a numbered picture and a beep every 3 seconds, no camera or microphone needed) and the viewer (joins the same room and reads what arrives), so both
   ends share one clock and the delay is measured exactly, not guessed. Round trip, jitter, loss and freezes come from the browser's own WebRTC statistics.
   Open it on a phone's browser over mobile data to test what your users' networks do. The numbers describe the path from this device to each provider's servers, with the web
   SDKs; the phone app uses its own SDKs, so treat them as a fair comparison of the two networks, not as the app's exact figures. */

const PROVIDERS = [
  { id: 'agora', label: 'Agora', getTokens: fetchAgoraTokens },
  { id: 'livekit', label: 'MS cloud', getTokens: fetchLivekitTokens },
]
const PROVIDER_LABEL = { agora: 'Agora', livekit: 'MS cloud' } // the MS cloud name is set from the server chosen on the page (see StreamTest)
const TONE = { good: 'success', ok: 'warning', poor: 'danger' }
const RATE_WORD = { good: 'Good', ok: 'OK', poor: 'Poor' }
const PHASE_WORD = { tokens: 'getting a token', host: 'starting the host', viewer: 'joining as a viewer', measuring: 'measuring', closing: 'closing' }

function fmt(v, unit) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  if (unit === 'ms') return `${Math.round(v).toLocaleString()} ms`
  if (unit === '%') return `${v}%`
  if (unit === 'fps') return `${v} fps`
  if (unit === 'kbps') return `${Math.round(v).toLocaleString()} kbps`
  return String(v)
}

const when = (iso) => (iso ? new Date(iso).toLocaleString() : '—')

function connectionNow() {
  const c = typeof navigator !== 'undefined' ? navigator.connection : null
  if (!c) return { type: '', text: 'The browser does not say what kind of network this is.' }
  const bits = [c.effectiveType && c.effectiveType.toUpperCase(), c.downlink ? `about ${c.downlink} Mbps down` : null, c.rtt ? `${c.rtt} ms round trip (browser estimate)` : null, c.saveData ? 'data saver ON' : null].filter(Boolean)
  return { type: c.effectiveType || '', text: bits.join(' · ') || 'unknown' }
}

export function StreamTest({ root = 'Platform' }) {
  const toast = useToast()
  const [label, setLabel] = useState('')
  const [presetId, setPresetId] = useState('low')
  const [durationS, setDurationS] = useState(30)
  const [rounds, setRounds] = useState(2)
  const [withAudio, setWithAudio] = useState(true)
  const [mscServer, setMscServer] = useState('insanger')   // which MS cloud server the MS cloud side measures: 'livecore' | 'insanger' (2026-12-05)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState(null)   // { round, rounds, provider, phase, elapsedMs, totalMs, frames }
  const [runs, setRuns] = useState([])             // finished runs of this session
  const [batchId, setBatchId] = useState(null)
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [deleting, setDeleting] = useState(null)
  const abortRef = useRef(null)
  const history = useAsyncData(() => listRuns(), [])
  const net = useMemo(connectionNow, [running])

  useEffect(() => () => abortRef.current?.abort(), [])   // leaving the page stops a test

  PROVIDER_LABEL.livekit = mscLabel(mscServer)
  const preset = PRESETS[presetId]
  const minutes = Math.round(rounds * 2 * ((durationS + 12) / 60) * 10) / 10   // participant-minutes per provider: host + viewer, the join time included

  async function start() {
    const ctl = new AbortController()
    abortRef.current = ctl
    const id = crypto.randomUUID()
    setBatchId(id); setRuns([]); setSaved(false); setSaveError(''); setRunning(true)
    const done = []
    try {
      outer: for (let r = 1; r <= rounds; r++) {
        // A B, then B A: any drift in the network over the minutes lands on both providers alike
        const providers = [PROVIDERS[0], { ...PROVIDERS[1], getTokens: (room) => fetchLivekitTokens(room, mscServer) }]
        const order = r % 2 === 1 ? providers : [...providers].reverse()
        for (const p of order) {
          if (ctl.signal.aborted) break outer
          const res = await runProbe({
            adapter: ADAPTERS[p.id], getTokens: p.getTokens, room: newProbeRoom(), preset, durationMs: durationS * 1000, withAudio, signal: ctl.signal,
            onProgress: (pr) => setProgress({ round: r, rounds, provider: p.id, ...pr }),
          })
          if (res.error === 'Stopped') break outer
          res.round = r
          done.push(res)
          setRuns([...done])
          await new Promise((ok) => setTimeout(ok, 1500))   // let the last leave settle on the servers
        }
      }
    } finally {
      setRunning(false); setProgress(null); abortRef.current = null
    }
  }

  const stop = () => abortRef.current?.abort()

  const byProvider = useMemo(() => ({ agora: runs.filter((r) => r.provider === 'agora'), livekit: runs.filter((r) => r.provider === 'livekit') }), [runs])
  const merged = useMemo(() => ({ agora: mergeRuns(byProvider.agora), livekit: mergeRuns(byProvider.livekit) }), [byProvider])
  const score = useMemo(() => tally(merged.agora, merged.livekit), [merged])
  const anyRun = runs.length > 0

  async function save() {
    setSaving(true); setSaveError('')
    try {
      const rows = runs.map((r) => ({
        batch_id: batchId, provider: r.provider, label: `${label.trim()}${label.trim() ? ' · ' : ''}${mscLabel(mscServer)}`, network_type: net.type, user_agent: navigator.userAgent, duration_s: r.durationS, with_video: true, ok: r.ok, error: r.error,
        metrics: { ...r.metrics, round: r.round, preset: presetId, with_audio: withAudio, warnings: r.warnings },
      }))
      await saveRuns(rows)
      setSaved(true); toast('Test saved'); history.reload()
    } catch (e) {
      setSaveError(e?.message || 'Could not save')
    } finally { setSaving(false) }
  }

  async function removeBatch() {
    try { await deleteBatch(deleting.batchId); toast('Test removed'); setDeleting(null); history.reload() } catch (e) { toast(e?.message || 'Could not remove'); setDeleting(null) }
  }

  const sessions = useMemo(() => groupBatches(history.data || []), [history.data])
  const historyMissing = String(history.error || '') === RUNS_NOT_INSTALLED

  return (
    <>
      <PageHeader title="Stream Test" crumbs={['Home', root, 'Stream Test']} />

      <Card className="mb-16">
        <div className="card__body hstack" style={{ gap: 10, fontSize: 13, alignItems: 'flex-start' }}>
          <Icon name="activity" size={18} />
          <span className="muted">
            Runs the same test on Agora and on MS cloud, one after the other, and puts the numbers side by side: how fast a picture and a sound get from a host to a viewer, how far each
            provider’s server is, and how steady the connection is. This browser plays both the host and the viewer (no camera or microphone is used), so the timing is exact.
            Open this page in a phone’s browser on mobile data to test what your users’ networks do. These are the web SDKs on this device’s network: a fair comparison of the two
            servers and paths, not the app’s exact figures.
          </span>
        </div>
      </Card>

      <Card title="Run a test" className="mb-16">
        <div className="card__body">
          <div className="form-grid" style={{ marginBottom: 12 }}>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label>Where and on what network (written with the result)</label>
              <input className="input" value={label} maxLength={80} placeholder="e.g. Mumbai office wifi, Jio 4G in Pune, Airtel 4G weak signal" onChange={(e) => setLabel(e.target.value)} disabled={running} />
            </div>
            <div className="field">
              <label>Picture quality</label>
              <select className="select" value={presetId} onChange={(e) => setPresetId(e.target.value)} disabled={running}>
                {Object.values(PRESETS).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Each run lasts</label>
              <select className="select" value={durationS} onChange={(e) => setDurationS(Number(e.target.value))} disabled={running}>
                {[20, 30, 60].map((s) => <option key={s} value={s}>{s} seconds</option>)}
              </select>
            </div>
            <div className="field">
              <label>Rounds (each round tests both)</label>
              <select className="select" value={rounds} onChange={(e) => setRounds(Number(e.target.value))} disabled={running}>
                {[1, 2, 3].map((n) => <option key={n} value={n}>{n}{n === 1 ? ' round' : ' rounds'}</option>)}
              </select>
            </div>
            <div className="field">
              <label>MS cloud server</label>
              <select className="select" value={mscServer} onChange={(e) => setMscServer(e.target.value)} disabled={running}>
                <option value="insanger">Insanger</option>
              </select>
            </div>
            <div className="field">
              <label>Sound</label>
              <label className="hstack" style={{ gap: 8, fontWeight: 400, height: 38 }}>
                <input type="checkbox" checked={withAudio} onChange={(e) => setWithAudio(e.target.checked)} disabled={running} /> Also measure the sound (a beep every 3 s)
              </label>
            </div>
          </div>

          <div className="muted" style={{ fontSize: 12.5, marginBottom: 12, lineHeight: 1.6 }}>
            Your network now: {net.text}. A test of {rounds} × 2 runs of {durationS} s takes about {Math.round(rounds * 2 * (durationS + 15) / 60 * 10) / 10} minutes and uses about {minutes} participant-minutes on each provider.
            Keep this tab in front while it runs: browsers slow a hidden tab and the numbers become unreliable.
          </div>

          <div className="hstack" style={{ gap: 10 }}>
            {!running
              ? <Button variant="primary" icon="activity" onClick={start}>Start test</Button>
              : <Button variant="danger" icon="x" onClick={stop}>Stop</Button>}
            {running && progress && <ProgressLine progress={progress} />}
          </div>
        </div>
      </Card>

      {anyRun && (
        <Card
          title="Result"
          sub={`${rounds > 1 ? `Middle value of ${Math.max(byProvider.agora.length, byProvider.livekit.length)} round(s). ` : ''}${label.trim() ? `${label.trim()} · ` : ''}${net.text}`}
          className="mb-16"
          action={saved
            ? <Badge tone="success">Saved</Badge>
            : <Button variant="primary" icon="check" onClick={save} disabled={saving || running}>{saving ? 'Saving…' : 'Save this result'}</Button>}
        >
          <div className="card__body">
            {saveError && <div className="muted" style={{ color: 'var(--danger, #c0392b)', fontSize: 13, marginBottom: 10 }}>{saveError}</div>}
            <Scoreboard score={score} merged={merged} />
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table className="data">
                <thead>
                  <tr><th>Measurement</th><th style={{ textAlign: 'right' }}>Agora</th><th style={{ textAlign: 'right' }}>MS cloud</th><th>Better</th></tr>
                </thead>
                <tbody>
                  {METRICS.map((m) => {
                    const a = merged.agora[m.key], l = merged.livekit[m.key]
                    const win = compareMetric(m.key, a, l)
                    return (
                      <tr key={m.key} title={m.hint}>
                        <td>{m.label}</td>
                        <td style={{ textAlign: 'right' }}><Cell value={a} unit={m.unit} rating={rate(m.key, a)} win={win === 'a'} /></td>
                        <td style={{ textAlign: 'right' }}><Cell value={l} unit={m.unit} rating={rate(m.key, l)} win={win === 'b'} /></td>
                        <td className="muted">{win === 'a' ? 'Agora' : win === 'b' ? 'MS cloud' : win === 'tie' ? 'About the same' : '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="muted" style={{ fontSize: 12, marginTop: 8, lineHeight: 1.6 }}>
              Good / OK / Poor is our own guidance for a live room, not an industry standard. Picture delay is accurate to about one frame (50 ms). “Better” ignores differences smaller than the measurement noise.
              Agora does not report jitter or freezes to the web page, so those two stay blank for it.
            </div>
            <RunNotes runs={runs} />
          </div>
        </Card>
      )}

      <Card title="Saved tests" sub="Every saved session: compare places, networks and days." action={<Button icon="refresh" onClick={history.reload}>Refresh</Button>}>
        {historyMissing ? (
          <div className="card__body muted" style={{ fontSize: 13 }}>{RUNS_NOT_INSTALLED}</div>
        ) : (
          <AsyncView loading={history.loading} error={history.error} reload={history.reload}>
            {sessions.length === 0 ? (
              <div className="card__body muted" style={{ fontSize: 13 }}>Nothing saved yet. Run a test and press “Save this result”.</div>
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr><th>When</th><th>By</th><th>Where / network</th><th style={{ textAlign: 'right' }}>Picture delay<br /><span className="muted">Agora · MS cloud</span></th><th style={{ textAlign: 'right' }}>Round trip<br /><span className="muted">Agora · MS cloud</span></th><th style={{ textAlign: 'right' }}>Lost<br /><span className="muted">Agora · MS cloud</span></th><th>Won</th><th /></tr>
                  </thead>
                  <tbody>
                    {sessions.map((s) => (
                      <tr key={s.batchId} title={s.errors.join('\n')}>
                        <td>{when(s.at)}</td>
                        <td>{s.who || '—'}</td>
                        <td>{s.label || '—'}{s.network ? <span className="muted"> · {s.network.toUpperCase()}</span> : null} <span className="muted">· {s.rounds} round{s.rounds === 1 ? '' : 's'}</span></td>
                        <td style={{ textAlign: 'right' }}>{fmt(s.agora.delay_p50_ms, 'ms')} · {fmt(s.livekit.delay_p50_ms, 'ms')}</td>
                        <td style={{ textAlign: 'right' }}>{fmt(s.agora.rtt_ms, 'ms')} · {fmt(s.livekit.rtt_ms, 'ms')}</td>
                        <td style={{ textAlign: 'right' }}>{fmt(s.agora.loss_pct, '%')} · {fmt(s.livekit.loss_pct, '%')}</td>
                        <td>{s.tally.a === s.tally.b ? <Badge>Even</Badge> : s.tally.a > s.tally.b ? <Badge tone="info">Agora {s.tally.a}–{s.tally.b}</Badge> : <Badge tone="violet">MS cloud {s.tally.b}–{s.tally.a}</Badge>}{s.errors.length > 0 && <> <Badge tone="danger">{s.errors.length} failed</Badge></>}</td>
                        <td style={{ textAlign: 'right' }}><Button size="sm" icon="trash" onClick={() => setDeleting(s)}>Remove</Button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </AsyncView>
        )}
      </Card>

      {deleting && (
        <ConfirmDialog
          title="Remove this saved test?" danger confirmLabel="Remove"
          message={`The ${deleting.rounds} round(s) saved on ${when(deleting.at)}${deleting.label ? ` (${deleting.label})` : ''} will be deleted for everyone. Only the person who saved it, or a Super Admin, can do this.`}
          onConfirm={removeBatch} onClose={() => setDeleting(null)}
        />
      )}
    </>
  )
}

function Cell({ value, unit, rating, win }) {
  return (
    <span className="hstack" style={{ gap: 8, justifyContent: 'flex-end' }}>
      <span style={{ fontWeight: win ? 700 : 400, whiteSpace: 'nowrap' }}>{fmt(value, unit)}</span>
      {rating ? <Badge tone={TONE[rating]}>{RATE_WORD[rating]}</Badge> : null}
    </span>
  )
}

function Scoreboard({ score, merged }) {
  const none = score.a + score.b + score.ties === 0
  if (none) return <div className="muted" style={{ fontSize: 13 }}>Nothing to compare yet: at least one measurement has to work on both providers.</div>
  const lead = score.a === score.b ? 'Even' : score.a > score.b ? 'Agora is ahead' : 'MS cloud is ahead'
  return (
    <div className="hstack" style={{ gap: 14, flexWrap: 'wrap' }}>
      <strong style={{ fontSize: 15 }}>{lead}</strong>
      <span className="muted" style={{ fontSize: 13 }}>Agora wins {score.a} · MS cloud wins {score.b} · about the same {score.ties} (of the measurements both could take)</span>
    </div>
  )
}

function ProgressLine({ progress }) {
  const { provider, phase, round, rounds, elapsedMs, totalMs, frames } = progress
  const pct = phase === 'measuring' && totalMs ? Math.min(100, (elapsedMs / totalMs) * 100) : 0
  return (
    <div style={{ flex: 1, minWidth: 220 }}>
      <div style={{ fontSize: 12.5, marginBottom: 4 }}>
        Round {round} of {rounds} · <strong>{PROVIDER_LABEL[provider]}</strong> · {PHASE_WORD[phase] || phase}
        {phase === 'measuring' ? ` · ${Math.round(elapsedMs / 1000)} of ${Math.round(totalMs / 1000)} s · ${frames} frames` : ''}
      </div>
      <div className="progress"><span style={{ width: `${pct}%` }} /></div>
    </div>
  )
}

/* failures and warnings of the runs, and each round's own numbers on request */
function RunNotes({ runs }) {
  const notes = runs.flatMap((r) => [
    ...(r.ok ? [] : [{ tone: 'danger', text: `Round ${r.round}, ${PROVIDER_LABEL[r.provider]}: failed — ${r.error}` }]),
    ...r.warnings.map((w) => ({ tone: 'warning', text: `Round ${r.round}, ${PROVIDER_LABEL[r.provider]}: ${w}` })),
  ])
  return (
    <>
      {notes.length > 0 && (
        <div className="vstack" style={{ gap: 6, marginTop: 12 }}>
          {notes.map((n, i) => <div key={i} style={{ fontSize: 12.5 }}><Badge tone={n.tone}>{n.tone === 'danger' ? 'Failed' : 'Note'}</Badge> {n.text}</div>)}
        </div>
      )}
      <details style={{ marginTop: 12 }}>
        <summary className="muted" style={{ cursor: 'pointer', fontSize: 12.5 }}>Each round on its own</summary>
        <div className="table-wrap" style={{ marginTop: 8 }}>
          <table className="data">
            <thead><tr><th>Round</th><th>Provider</th><th>Host starts</th><th>First picture</th><th>Delay typical</th><th>Delay worst 5%</th><th>Round trip</th><th>Lost</th><th>Frames delivered</th></tr></thead>
            <tbody>
              {runs.map((r, i) => (
                <tr key={i}>
                  <td>{r.round}</td><td>{PROVIDER_LABEL[r.provider]}{r.ok ? '' : ' (failed)'}</td>
                  <td>{fmt(r.metrics.sender_connect_ms, 'ms')}</td><td>{fmt(r.metrics.viewer_first_frame_ms, 'ms')}</td>
                  <td>{fmt(r.metrics.delay_p50_ms, 'ms')}</td><td>{fmt(r.metrics.delay_p95_ms, 'ms')}</td>
                  <td>{fmt(r.metrics.rtt_ms, 'ms')}</td><td>{fmt(r.metrics.loss_pct, '%')}</td><td>{fmt(r.metrics.frames_delivered_pct, '%')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  )
}
