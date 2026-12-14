import { useCallback, useEffect, useState } from 'react'
import { Card, Button, Badge, ConfirmDialog, useToast } from './ui.jsx'
import UserPicker from './UserPicker.jsx'
import { searchProfileOptions } from '../lib/coins.js'
import { endLiveNow } from '../lib/staffLive.js'
import { listOfficialRooms, openOfficialRoom, setOfficialRoomAdmin } from '../lib/officialRoom.js'
import { checkRoomForm, checkNewAdmin, personLabel, SEAT_CHOICES, MAX_ROOM_ADMINS, MAX_ROOM_TITLE } from '../lib/officialRoomRules.js'
import { num } from '../data/util.js'

/* Go Live -> the official audio room that stays open 24/7. Nobody has to broadcast it: it is an ordinary audio room of an app account that is never closed for being silent.
   People join, take seats and talk; its admins (chosen here) moderate it from their own phones. Hidden while the project does not have the database update. */

const REFRESH_MS = 30_000

export default function OfficialRoomCard() {
  const toast = useToast()
  const [rooms, setRooms] = useState(undefined)        // undefined = loading, null = not on this project yet
  const [error, setError] = useState('')
  const [closing, setClosing] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try { setRooms(await listOfficialRooms()); setError('') } catch (e) { setError(e?.message || 'Could not read the official room'); setRooms((r) => r ?? []) }
  }, [])
  useEffect(() => {
    load()
    const t = setInterval(load, REFRESH_MS)
    return () => clearInterval(t)
  }, [load])

  if (rooms === null || rooms === undefined) return null

  const run = async (action, done) => {
    setBusy(true)
    try { await action(); if (done) toast(done); await load() } catch (e) { toast(e?.message || 'Something went wrong') } finally { setBusy(false) }
  }

  return (
    <Card
      className="mb-16"
      title="Official audio room (open 24/7)"
      sub="An audio room that stays open without anyone broadcasting it. People join it in the app, take seats and talk; the admins you choose moderate it."
    >
      <div className="card__body">
        {error && <div className="hint" style={{ color: 'var(--danger, #c0392b)', marginBottom: 12 }}>{error}</div>}
        {rooms.length === 0
          ? <OpenRoomForm busy={busy} onOpen={(host, title, seats) => run(() => openOfficialRoom(host, title, seats), 'The official room is open.')} />
          : rooms.map((room) => (
            <RoomPanel
              key={room.id}
              room={room}
              busy={busy}
              onAdd={(adminId) => run(() => setOfficialRoomAdmin(room.id, adminId, true), 'Admin added.')}
              onRemove={(adminId) => run(() => setOfficialRoomAdmin(room.id, adminId, false), 'Admin removed.')}
              onClose={() => setClosing(room)}
            />
          ))}
      </div>
      {closing && (
        <ConfirmDialog
          title="Close the official room?"
          confirmLabel="Close room"
          danger
          busy={busy}
          message={`"${closing.title}" ends for everyone in it. You can open it again; its admins are kept.`}
          onConfirm={async () => { await run(() => endLiveNow(closing.id), 'The room is closed.'); setClosing(null) }}
          onClose={() => setClosing(null)}
        />
      )}
    </Card>
  )
}

function OpenRoomForm({ busy, onOpen }) {
  const [host, setHost] = useState('')
  const [title, setTitle] = useState('')
  const [seats, setSeats] = useState(8)
  const problem = checkRoomForm({ hostId: host, title, seats })
  return (
    <>
      <div className="form-grid">
        <div className="field">
          <label>Room account</label>
          <UserPicker value={host} onChange={setHost} onSearch={searchProfileOptions} placeholder="Search by User ID, name or username…" />
          <div className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>The app account the room belongs to (its name and picture are shown; gifts to the host go to it). Use an account made for this.</div>
        </div>
        <div className="field">
          <label>Title <span className="muted">({title.trim().length}/{MAX_ROOM_TITLE})</span></label>
          <input className="input" value={title} maxLength={MAX_ROOM_TITLE + 20} placeholder="Shown on the room's card in the app" onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="field">
          <label>Seats</label>
          <select className="input" value={seats} onChange={(e) => setSeats(Number(e.target.value))}>
            {SEAT_CHOICES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      </div>
      <div className="hstack wrap" style={{ gap: 12, marginTop: 12 }}>
        <Button variant="primary" icon="radio" disabled={!!problem || busy} onClick={() => onOpen(host, title, seats)}>{busy ? 'Opening…' : 'Open the room'}</Button>
        {problem && <span className="muted" style={{ fontSize: 12.5 }}>{problem}</span>}
      </div>
    </>
  )
}

function RoomPanel({ room, busy, onAdd, onRemove, onClose }) {
  const [adminId, setAdminId] = useState('')
  const [pickerKey, setPickerKey] = useState(0)          // empties the search box after an add
  const problem = checkNewAdmin({ adminId, hostId: room.hostId, admins: room.admins })
  return (
    <div>
      <div className="hstack wrap spread" style={{ gap: 12, marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 600 }}>{room.title} <Badge tone="success">Open</Badge></div>
          <div className="muted" style={{ fontSize: 13 }}>{personLabel(room.host)} · {num(room.seats)} seats · {num(room.watching)} watching</div>
        </div>
        <Button variant="danger" icon="xCircle" disabled={busy} onClick={onClose}>Close room</Button>
      </div>

      <div style={{ fontWeight: 600, marginBottom: 6 }}>Admins ({room.admins.length}/{MAX_ROOM_ADMINS})</div>
      {room.admins.length === 0 && <div className="muted" style={{ fontSize: 13, marginBottom: 8 }}>No admins yet. Add at least one: somebody has to moderate the room.</div>}
      {room.admins.map((a) => (
        <div key={a.id} className="hstack spread" style={{ gap: 10, padding: '6px 0', borderBottom: '1px solid var(--border, #e5e7eb)' }}>
          <span>{personLabel(a)}</span>
          <Button size="sm" icon="x" disabled={busy} onClick={() => onRemove(a.id)}>Remove</Button>
        </div>
      ))}
      <div className="hstack wrap" style={{ gap: 10, marginTop: 10, alignItems: 'center' }}>
        <div style={{ minWidth: 280, flex: 1, maxWidth: 420 }}>
          <UserPicker key={pickerKey} value={adminId} onChange={setAdminId} onSearch={searchProfileOptions} placeholder="Add an admin: User ID, name or username…" />
        </div>
        <Button size="sm" variant="primary" disabled={!!problem || busy} onClick={() => { onAdd(adminId); setAdminId(''); setPickerKey((k) => k + 1) }}>Add admin</Button>
        {adminId && problem && <span className="muted" style={{ fontSize: 12.5 }}>{problem}</span>}
      </div>
      <div className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
        An admin opens the room in the app like anyone else and can remove people, ban them from the room, turn their chat off, and mute, lock or clear seats. To list the room first, use "Feature at the top" below.
      </div>
    </div>
  )
}
