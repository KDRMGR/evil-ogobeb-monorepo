import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PageHeader, Card, Button, Badge, ConfirmDialog, PillTabs, useToast } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'
import UserPicker from '../../components/UserPicker.jsx'
import OfficialRoomCard from '../../components/OfficialRoomCard.jsx'
import DataTable from '../../components/DataTable.jsx'
import { searchProfileOptions } from '../../lib/coins.js'
import { num } from '../../data/util.js'
import {
  startStaffLive, staffLiveHeartbeat, endLiveNow, fetchStaffLiveToken, listRunningLives, readLive, changeFeaturedOrder, getBoostSettings, saveBoostSettings,
} from '../../lib/staffLive.js'
import { openCamera, stopStream, listDevices, startBroadcast, watchMicLevel } from '../../lib/staffLivePublisher.js'
import { checkLiveForm, featuredFirst, rankLabel, sinceLabel, liveErrorText, mediaErrorText, modeLabel, watchingLabel, checkBoostSettings, MAX_BOOST_MINIMUM, LIVE_KINDS, MAX_TITLE } from '../../lib/staffLiveRules.js'

/* Master / Super Admin -> Go Live.
   1. "Start a live": pick a live type (video or audio), a host account and a title, turn on this device's camera and microphone (just the microphone for an audio live), press Go live. It is a REAL live on MS cloud: every phone lists it, joins it, chats and
      gifts in it like any other live (the database row is made by admin_start_live; the panel sends the picture with a publisher token from the `staff-live-token` function).
      It is the HOST's live: the host's followers get the usual "is live" notice, gifts go to the host account and its live hours count. Keep this page open while on air: closing it ends the live.
   2. "Lives right now": every running live, with Feature / Move / Remove. Featured lives come first in the app's list (rank 1 at the very top), then the rest by viewers.
      Featuring: apps with the featured order list those lives first; older apps are shown a lifted viewer number so they list them first too (database migration 20261130110000).
   3. "Official audio room (open 24/7)" (components/OfficialRoomCard.jsx, database migration 20261208150000): a room nobody has to broadcast, with admins chosen here. */

const hostLabels = new Map()   // account id -> "Name (@username) · ID 100123", filled by the search below so the page can name who goes live
async function searchHosts(text) {
  const options = await searchProfileOptions(text)
  for (const o of options) hostLabels.set(o.value, o.label)
  return options
}

const HEARTBEAT_MS = 20_000
const POLL_VIEWERS_MS = 10_000
const LIST_REFRESH_MS = 15_000

export function GoLive({ root = 'Platform' }) {
  return (
    <>
      <PageHeader title="Go Live" crumbs={['Home', root, 'Go Live']} />
      <StartLiveCard />
      <OfficialRoomCard />
      <RunningLives />
    </>
  )
}

/* ------------------------------------------------------------------ start a live */
function StartLiveCard() {
  const toast = useToast()
  const [host, setHost] = useState('')
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState('video')                // video | audio (an audio room: microphone only)
  const [level, setLevel] = useState(0)                    // how loud the microphone is, 0..1 (audio lives show it)
  const [stream, setStream] = useState(null)             // the camera + microphone being previewed / broadcast
  const [devices, setDevices] = useState({ cameras: [], mics: [] })
  const [cameraId, setCameraId] = useState('')
  const [micId, setMicId] = useState('')
  const [mediaError, setMediaError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [phase, setPhase] = useState('idle')              // idle | starting | live | ending
  const [live, setLive] = useState(null)                  // { id, hostLabel, title, startedAt }
  const [link, setLink] = useState('live')                // live | reconnecting | lost
  const [viewers, setViewers] = useState(0)
  const [micOn, setMicOn] = useState(true)
  const [camOn, setCamOn] = useState(true)
  const [, tick] = useState(0)
  const videoRef = useRef(null)
  const ctlRef = useRef(null)
  const liveRef = useRef(null)
  const streamRef = useRef(null)

  useEffect(() => { if (videoRef.current) videoRef.current.srcObject = stream || null }, [stream, kind])
  useEffect(() => { streamRef.current = stream }, [stream])
  // an audio live shows how loud the microphone is, so you can see it hears you before anything goes out
  useEffect(() => {
    if (kind !== 'audio' || !stream) { setLevel(0); return undefined }
    const stop = watchMicLevel(stream, setLevel)
    return () => { stop(); setLevel(0) }
  }, [kind, stream])

  const isAudio = kind === 'audio'
  const formError = checkLiveForm({ hostId: host, title, kind })
  const cameraInfo = useMemo(() => {
    const s = isAudio ? null : stream?.getVideoTracks()[0]?.getSettings?.()
    return s?.width && s?.height ? `${s.width} × ${s.height}${s.width > s.height ? ' (landscape: the app will crop it to fit the phone screen)' : ''}` : ''
  }, [stream, isAudio])

  const turnOnCamera = useCallback(async (opts = {}) => {
    setMediaError('')
    try {
      stopStream(streamRef.current)
      const s = await openCamera({ videoDeviceId: opts.cameraId, audioDeviceId: opts.micId, audioOnly: (opts.kind ?? kind) === 'audio' })
      setStream(s)
      setDevices(await listDevices())
      setCameraId(s.getVideoTracks()[0]?.getSettings?.().deviceId || '')
      setMicId(s.getAudioTracks()[0]?.getSettings?.().deviceId || '')
    } catch (e) {
      setStream(null)
      setMediaError(mediaErrorText(e))
    }
  }, [kind])

  const turnOffCamera = () => { stopStream(streamRef.current); setStream(null) }

  // changing the live type while the camera / microphone is on opens it again the right way (no camera for an audio live)
  const changeKind = (next) => {
    if (next === kind) return
    setKind(next)
    if (streamRef.current) turnOnCamera({ kind: next, micId })
  }

  /* on air: the heartbeat that keeps the live from being ended as stale, the viewer count, the clock */
  useEffect(() => {
    if (phase !== 'live' || !live) return undefined
    const beat = setInterval(() => { staffLiveHeartbeat(live.id).catch(() => { /* a missed beat or two is fine */ }) }, HEARTBEAT_MS)
    const poll = setInterval(async () => {
      try {
        const row = await readLive(live.id)
        if (row) setViewers(Number(row.viewer_count || 0))
        if (row && row.status !== 'live') { toast('This live was ended.'); await finish(false) }
      } catch { /* the next poll tries again */ }
    }, POLL_VIEWERS_MS)
    const clock = setInterval(() => tick((n) => n + 1), 1000)
    const leave = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', leave)
    return () => { clearInterval(beat); clearInterval(poll); clearInterval(clock); window.removeEventListener('beforeunload', leave) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, live])

  /* leaving the page ends the live (the camera stops with it) */
  useEffect(() => () => {
    const current = liveRef.current
    stopStream(streamRef.current)
    if (current) { ctlRef.current?.stop(); endLiveNow(current.id).catch(() => { /* the stale-live job ends it within 90 s */ }) }
  }, [])

  const goLive = async () => {
    setConfirming(false)
    setPhase('starting')
    let id = null
    try {
      id = await startStaffLive(host, title, kind)
      const tok = await fetchStaffLiveToken(id)
      ctlRef.current = await startBroadcast({ url: tok.url, token: tok.token, stream, onState: setLink })
      const info = { id, kind, hostLabel: hostLabels.get(host) || 'the host account', title: title.trim(), startedAt: new Date().toISOString() }
      liveRef.current = info
      setLive(info); setLink('live'); setViewers(0); setMicOn(true); setCamOn(true); setPhase('live')
    } catch (e) {
      if (id) endLiveNow(id).catch(() => { /* the stale-live job ends it within 90 s */ })
      try { await ctlRef.current?.stop() } catch { /* nothing to stop */ }
      ctlRef.current = null
      setPhase('idle')
      toast(liveErrorText(e))
    }
  }

  async function finish(callEnd = true) {
    const current = liveRef.current
    setPhase('ending')
    try { await ctlRef.current?.stop() } catch { /* gone */ }
    ctlRef.current = null
    if (current && callEnd) { try { await endLiveNow(current.id) } catch (e) { toast(liveErrorText(e)) } }
    liveRef.current = null
    setLive(null)
    setHost('')       // the host box comes back empty (its search field does not remember the last pick), so a new live always asks for its host again
    setPhase('idle')
  }

  const toggleMic = async () => { const next = !micOn; setMicOn(next); try { await ctlRef.current?.setMic(next) } catch { setMicOn(!next) } }
  const toggleCam = async () => { const next = !camOn; setCamOn(next); try { await ctlRef.current?.setCamera(next) } catch { setCamOn(!next) } }

  const onAir = phase === 'live' || phase === 'ending'
  const busy = phase === 'starting' || phase === 'ending'

  return (
    <Card
      className="mb-16"
      title="Start a live"
      sub="A real video or audio live, started from this device for a host account you choose. It shows in the app like any other live."
    >
      <div className="card__body">
        <div className="hint" style={{ marginBottom: 14 }}>
          It is that host account's live: its followers are told it is live, gifts sent in it go to that account and its live hours count. Closing this page ends the live.
        </div>
        <div className="field" style={{ marginBottom: 14 }}>
          <label>Live type</label>
          <div style={onAir || busy ? { pointerEvents: 'none', opacity: 0.6, display: 'inline-block' } : { display: 'inline-block' }}>
            <PillTabs tabs={LIVE_KINDS} value={onAir ? live?.kind || kind : kind} onChange={changeKind} />
          </div>
          <div className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>
            {(onAir ? live?.kind || kind : kind) === 'audio'
              ? 'An audio room: only the microphone goes out, and the app opens it as an audio room with 8 seats.'
              : 'A video live: this device\'s camera and microphone go out.'}
          </div>
        </div>
        <div className="form-grid">
          <div className="field">
            <label>Host account</label>
            {onAir ? (
              <input className="input" readOnly value={live?.hostLabel || ''} />
            ) : (
              <UserPicker value={host} onChange={setHost} onSearch={searchHosts} placeholder="Search by User ID, name or username…" />
            )}
          </div>
          <div className="field">
            <label>Title <span className="muted">({title.trim().length}/{MAX_TITLE})</span></label>
            <input className="input" value={onAir ? live?.title || '' : title} readOnly={onAir} maxLength={MAX_TITLE + 20} placeholder="Shown on the live's card in the app" onChange={(e) => setTitle(e.target.value)} />
          </div>
        </div>

        <div className="hstack wrap" style={{ gap: 18, alignItems: 'flex-start', marginTop: 14 }}>
          <div>
            <div style={{ width: 216, height: 384, background: '#0b0c10', borderRadius: 12, overflow: 'hidden', position: 'relative' }}>
              {isAudio ? (
                <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#c9ced8', textAlign: 'center', padding: 18 }} data-testid="audio-preview">
                  <div>
                    <Icon name="radio" size={44} />
                    <div style={{ fontSize: 14, fontWeight: 600, marginTop: 10 }}>Audio live</div>
                    <div style={{ fontSize: 12.5, color: '#9aa0aa', marginTop: 4 }}>{stream ? (micOn ? 'Speak: the bar moves when the microphone hears you' : 'Microphone muted') : 'Microphone is off'}</div>
                    <div style={{ height: 8, background: '#23262e', borderRadius: 4, marginTop: 16, overflow: 'hidden' }} aria-label="Microphone level">
                      <div style={{ height: '100%', width: `${Math.round((micOn ? level : 0) * 100)}%`, background: level > 0.85 ? '#e0a100' : '#2ecc71', transition: 'width 80ms linear' }} />
                    </div>
                  </div>
                </div>
              ) : (
                <video ref={videoRef} autoPlay muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} />
              )}
              {!stream && !isAudio && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#9aa0aa', fontSize: 13, textAlign: 'center', padding: 14 }}>Camera is off</div>}
              {onAir && <span style={{ position: 'absolute', top: 10, left: 10 }}><Badge tone={link === 'live' ? 'danger' : 'warning'}>{link === 'live' ? (isAudio ? '● ON AIR · AUDIO' : '● ON AIR') : link === 'reconnecting' ? 'Reconnecting…' : 'Connection lost'}</Badge></span>}
            </div>
            {cameraInfo && !isAudio && <div className="muted" style={{ fontSize: 12, marginTop: 6, maxWidth: 216 }}>Camera: {cameraInfo}</div>}
          </div>

          <div style={{ flex: 1, minWidth: 260 }}>
            {!onAir && (
              <>
                <div className="hstack wrap" style={{ gap: 10, marginBottom: 12 }}>
                  {!stream
                    ? <Button variant="primary" icon={isAudio ? 'radio' : 'video'} onClick={() => turnOnCamera()} disabled={busy}>{isAudio ? 'Turn on microphone' : 'Turn on camera and microphone'}</Button>
                    : <Button icon="x" onClick={turnOffCamera} disabled={busy}>Turn off</Button>}
                </div>
                {mediaError && <div className="hint" style={{ color: 'var(--danger, #c0392b)', marginBottom: 10 }}>{mediaError}</div>}
                {stream && (
                  <div className="form-grid" style={{ marginBottom: 12 }}>
                    {!isAudio && (
                    <div className="field">
                      <label>Camera</label>
                      <select className="input" value={cameraId} onChange={(e) => { setCameraId(e.target.value); turnOnCamera({ cameraId: e.target.value, micId }) }}>
                        {devices.cameras.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                      </select>
                    </div>
                    )}
                    <div className="field">
                      <label>Microphone</label>
                      <select className="input" value={micId} onChange={(e) => { setMicId(e.target.value); turnOnCamera({ cameraId: isAudio ? undefined : cameraId, micId: e.target.value }) }}>
                        {devices.mics.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                      </select>
                    </div>
                  </div>
                )}
                <Button variant="primary" icon="radio" disabled={!stream || !!formError || busy} onClick={() => setConfirming(true)}>
                  {phase === 'starting' ? 'Starting…' : 'Go live'}
                </Button>
                {stream && formError && <div className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>{formError}</div>}
                {!stream && <div className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>{isAudio ? 'Turn on the microphone first: the page asks the browser\'s permission and shows the level here before anything goes out.' : 'Turn on the camera first: the page asks the browser\'s permission and shows the picture here before anything goes out.'}</div>}
              </>
            )}

            {onAir && (
              <>
                <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>{live?.title}</div>
                <div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
                  {live?.hostLabel} · on air for {sinceLabel(live?.startedAt)} · <b>{num(viewers)}</b> watching
                </div>
                {link !== 'live' && (
                  <div className="hint" style={{ marginBottom: 12 }}>
                    {link === 'reconnecting'
                      ? 'The connection dropped and is coming back. Keep this page open.'
                      : 'The connection to the live server is lost. The live ends by itself in about 90 seconds unless you end it now or the connection returns.'}
                  </div>
                )}
                <div className="hstack wrap" style={{ gap: 10 }}>
                  <Button icon={micOn ? 'check' : 'x'} onClick={toggleMic} disabled={phase === 'ending'}>{micOn ? 'Microphone on' : 'Microphone muted'}</Button>
                  {!isAudio && <Button icon={camOn ? 'eye' : 'x'} onClick={toggleCam} disabled={phase === 'ending'}>{camOn ? 'Camera on' : 'Camera paused'}</Button>}
                  <Button variant="danger" icon="xCircle" onClick={() => finish(true)} disabled={phase === 'ending'}>{phase === 'ending' ? 'Ending…' : 'End live'}</Button>
                </div>
                <div className="muted" style={{ fontSize: 12.5, marginTop: 12 }}>Keep this tab open. If this computer sleeps or the page is closed the live ends within about 90 seconds.</div>
              </>
            )}
          </div>
        </div>
      </div>

      {confirming && (
        <ConfirmDialog
          title="Go live now?"
          confirmLabel="Go live"
          message={`This starts ${isAudio ? 'an audio' : 'a video'} live as ${hostLabels.get(host) || 'the chosen account'}, titled "${title.trim()}". Its followers are told it is live, anyone can join it in the app, and gifts sent in it go to that account.`}
          onConfirm={goLive}
          onClose={() => setConfirming(false)}
        />
      )}
    </Card>
  )
}

/* ------------------------------------------------------------------ the lift older apps are shown on featured lives */
/* Older apps only sort the live list by viewers. With this On, a running featured live is SHOWN with a viewer number high enough to be listed first (at least the minimum, and above the most watched live
   that is not featured); the real audience stays in the "Watching" column below. Off removes every lift at once (featured lives are then first only in apps that know the featured order).
   Hidden while the project does not have sabalive migration 20261130110000. */
function BoostSettings({ onSaved }) {
  const toast = useToast()
  const [saved, setSaved] = useState(undefined)         // undefined = loading, null = not on this project yet, else { enabled, minimum }
  const [enabled, setEnabled] = useState(true)
  const [minimum, setMinimum] = useState('0')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    getBoostSettings()
      .then((s) => { if (!alive) return; setSaved(s); if (s) { setEnabled(s.enabled); setMinimum(String(s.minimum)) } })
      .catch(() => { if (alive) setSaved(null) })
    return () => { alive = false }
  }, [])

  if (!saved) return null
  const problem = checkBoostSettings(minimum)
  const dirty = enabled !== saved.enabled || String(saved.minimum) !== String(Number(minimum))
  const save = async () => {
    setBusy(true)
    try {
      await saveBoostSettings(enabled, Number(minimum))
      setSaved({ enabled, minimum: Number(minimum) })
      toast('Saved. The apps follow within a few seconds.')
      onSaved?.()
    } catch (e) {
      toast(liveErrorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="card__body" style={{ borderBottom: '1px solid var(--border, #e5e7eb)' }}>
      <div style={{ fontWeight: 600, marginBottom: 6 }}>Featured lives in older apps</div>
      <div className="hstack wrap" style={{ gap: 18, alignItems: 'center' }}>
        <label className="hstack" style={{ gap: 8 }}>
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} disabled={busy} />
          <span>Show featured lives higher in older apps</span>
        </label>
        <label className="hstack" style={{ gap: 8, opacity: enabled ? 1 : 0.5 }}>
          <span>Lowest featured live shown as at least</span>
          <input className="input" style={{ width: 90 }} inputMode="numeric" value={minimum} disabled={!enabled || busy} onChange={(e) => setMinimum(e.target.value)} aria-label="Minimum viewers shown" />
          <span>viewers</span>
        </label>
        <Button size="sm" variant="primary" disabled={!dirty || !!problem || busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button>
      </div>
      {enabled && problem && <div className="muted" style={{ fontSize: 12.5, marginTop: 6, color: 'var(--danger, #c0392b)' }}>{problem}</div>}
      <div className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>
        Older apps only sort by viewers. <b>On:</b> each featured live is shown with a viewer number that lists it first: the lowest one as at least the minimum (0 to {MAX_BOOST_MINIMUM}) and above the most watched live that is not featured,
        and each one above it one more, so the order you set is the order they are listed in. 0 means just above the most watched live. Everybody sees that number, including the host. <b>Off:</b> no number is changed; featured lives are
        first only in apps that know the order. The real audience is always in the Watching column.
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ running lives and the featured order */
function RunningLives() {
  const toast = useToast()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState('')

  const load = useCallback(async () => {
    try { setRows(await listRunningLives()); setError('') } catch (e) { setError(liveErrorText(e)) }
  }, [])
  useEffect(() => {
    load()
    const t = setInterval(load, LIST_REFRESH_MS)
    return () => clearInterval(t)
  }, [load])

  const ordered = useMemo(() => featuredFirst(rows || []), [rows])
  const featuredCount = (rows || []).filter((r) => r.featuredRank !== null).length

  const change = async (row, action) => {
    setBusyId(row.id)
    try {
      await changeFeaturedOrder(rows, row.id, action)
      await load()
    } catch (e) {
      toast(liveErrorText(e))
      await load()
    } finally {
      setBusyId('')
    }
  }

  const actions = (r) => (r.featuredRank === null
    ? [
      { label: 'Feature at the top', icon: 'star', onClick: () => change(r, 'top') },
      { label: 'Feature after the others', icon: 'star', onClick: () => change(r, 'end') },
    ]
    : [
      { label: 'Move to the top', icon: 'arrowUp', onClick: () => change(r, 'top') },
      { label: 'Move up', icon: 'arrowUp', onClick: () => change(r, 'up') },
      { label: 'Move down', icon: 'arrowDown', onClick: () => change(r, 'down') },
      { label: 'Remove from featured', icon: 'x', onClick: () => change(r, 'remove') },
    ])

  return (
    <Card
      title="Lives right now"
      sub={`${num((rows || []).length)} running · ${num(featuredCount)} featured. Featured lives are listed first in the app, in this order, then the rest by viewers.`}
      action={<Button size="sm" icon="refresh" onClick={load}>Refresh</Button>}
    >
      <BoostSettings onSaved={load} />
      {error ? (
        <div className="card__body"><div className="hint" style={{ color: 'var(--danger, #c0392b)' }}>{error}</div></div>
      ) : (
        <DataTable
          rows={ordered}
          pageSize={10}
          searchKeys={['host', 'hostUsername', 'hostDisplayId', 'title']}
          searchPlaceholder="Search host, User ID or title…"
          rowActions={(r) => (busyId === r.id ? [] : actions(r))}
          emptyText={rows === null ? 'Loading…' : 'Nobody is live right now.'}
          columns={[
            { key: 'host', header: 'Host', sortable: true, render: (r) => <span><b>{r.host}</b>{r.hostUsername && <span className="muted"> @{r.hostUsername}</span>}{r.hostDisplayId !== '' && <span className="mono muted"> · ID {r.hostDisplayId}</span>}</span> },
            { key: 'title', header: 'Title', sortable: true },
            { key: 'mode', header: 'Type', sortable: true, render: (r) => <span className="muted">{modeLabel(r.mode)}</span> },
            { key: 'viewers', header: 'Watching', sortable: true, align: 'right', render: (r) => <span className="mono">{r.boost > 0 ? watchingLabel(r) : num(r.viewers)}</span> },
            { key: 'startedAt', header: 'Running', sortable: true, render: (r) => <span className="mono">{sinceLabel(r.startedAt)}</span> },
            { key: 'provider', header: 'Server', render: (r) => <span className="muted">{r.provider}</span> },
            { key: 'fromPanel', header: 'Started from', render: (r) => (r.fromPanel ? <Badge tone="info">Panel</Badge> : <span className="muted">App</span>) },
            { key: 'featuredRank', header: 'Order', sortable: true, render: (r) => (r.featuredRank !== null ? <Badge tone="success">{rankLabel(r.featuredRank)}</Badge> : <span className="muted">—</span>) },
          ]}
        />
      )}
      <div className="card__body" style={{ paddingTop: 0 }}>
        <div className="muted" style={{ fontSize: 12.5 }}>
          <Icon name="helpCircle" size={13} /> A featured live is listed first in every app. Apps that know the featured order use it; older apps only sort by viewers, so a featured live is shown with a viewer
          number just above the most watched live (refreshed every 30 seconds). <b>Watching</b> here is the real audience; the number the apps show is in brackets. A featured live that ends leaves the list by itself.
        </div>
      </div>
    </Card>
  )
}
