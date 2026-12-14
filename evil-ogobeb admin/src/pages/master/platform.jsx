import { useState } from 'react'
import { ListPage, StatGrid, AsyncView } from '../_templates.jsx'
import { PageHeader, Card, Button, Person, StatusBadge, Tag, Badge, PillTabs, KV, useToast, ConfirmDialog } from '../../components/ui.jsx'
import { personCol, adminCol, statusCol, numCol, moneyCol } from '../../components/cells.jsx'
import DataTable from '../../components/DataTable.jsx'
import EntityForm from '../../components/EntityForm.jsx'
import { AreaChart, BarChart, DonutChart } from '../../components/charts.jsx'
import Icon from '../../components/Icon.jsx'
import { loadReports } from '../../lib/reports.js'
import { AGENCIES, num } from '../../data/util.js'
import { useAsyncData } from '../../lib/useAsync.js'
import { useAuth } from '../../lib/auth.jsx'
import { isMasterRole } from '../../lib/panelRules.js'
import { SalaryReport, SalarySlabs, SALARY_TABS, SALARY_SEARCH_KEYS, SALARY_SEARCH_HINT, exportPayslips } from '../../components/SalaryReport.jsx'
import ExportButtons from '../../components/ExportButtons.jsx'
import { usd } from '../../lib/money.js'
import {
  listSalary, createSalaryPayment, updateSalaryPayment, setSalaryStatus,
  agencyOptions, SALARY_ROLES, SALARY_STATUSES,
} from '../../lib/salary.js'
import { searchProfileOptions } from '../../lib/coins.js'
import { useSalaryUser, SalaryUserPicker, SalaryUserNote } from '../../components/SalaryUserFilter.jsx'
import { listLiveRequests, decideLiveRequest } from '../../lib/workflows.js'
import ActiveRoomsGrid from '../../components/ActiveRoomsGrid.jsx'
import SystemKpis from '../../components/SystemKpis.jsx'
import {
  listBadges, createBadge, updateBadge, setBadgeStatus, grantBadge,
  listFrames, createFrame, updateFrame, setFrameStatus,
  listLeaderboardFrames, createLeaderboardFrame, updateLeaderboardFrame, setLeaderboardFrameStatus,
  profileOptions,
  BADGE_STATUSES, FRAME_STATUSES, FRAME_UNLOCK_TYPES, LBF_SCOPES, LBF_PERIODS, LBF_STATUSES,
} from '../../lib/gamification.js'
import { getLuckyBoxConfig, updateLuckyBoxConfig, COOLDOWN_MODES, listLuckyBoxLives, payLuckyBoxNow, listExtraLuckyBoxes, pullBackExtraLuckyBoxes, LB_RESULTS } from '../../lib/luckyBox.js'
import { uploadMedia, UPLOAD_ACCEPT } from '../../lib/storage.js'
import MediaPreview from '../../components/MediaPreview.jsx'
import LuckyBoxMonth from './luckyBoxMonth.jsx'

const gOpt = (v) => ({ value: v, label: v.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') })

/* ------------------------------------------------------------------ Live Requests */
export function LiveRequests() {
  const [view, setView] = useState('Requests')
  return (
    <>
      <PageHeader
        title="Live Requests"
        crumbs={['Home', 'Platform', 'Live Requests']}
        actions={<PillTabs tabs={['Requests', 'Active Rooms']} value={view} onChange={setView} />}
      />
      {view === 'Requests' ? <RequestsTable /> : <ActiveRooms />}
    </>
  )
}

function RequestsTable() {
  const toast = useToast()
  const { data: rows, loading, error, reload } = useAsyncData(listLiveRequests)
  const [busy, setBusy] = useState(false)
  /* A single misclick here makes a real user a host of whatever agency the
     row happens to belong to — this view spans every agency platform-wide,
     test agencies included, with nothing distinguishing them. Requiring an
     explicit confirmation that names both the user and the agency is the
     fix for that, not removing the oversight capability itself. */
  const [confirming, setConfirming] = useState(null) // { row, approve }

  const decide = async () => {
    const { row: r, approve } = confirming
    setBusy(true)
    try {
      await decideLiveRequest(r.id, approve)
      toast(`${r.host} — ${approve ? 'approved' : 'rejected'}`)
      setConfirming(null)
      reload()
    } catch (e) {
      toast(e.message || 'Could not update request')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AsyncView loading={loading} error={error} reload={reload}>
      <DataTable
        rows={rows || []}
        searchKeys={['host', 'username', 'userDisplayId', 'agency', 'type']}
        tabs={[
          { label: 'Pending', value: 'p', filter: (r) => r.status === 'Pending' },
          { label: 'Approved', value: 'a', filter: (r) => r.status === 'Approved' },
          { label: 'Rejected', value: 'r', filter: (r) => r.status === 'Rejected' },
          { label: 'All', value: 'all', filter: () => true },
        ]}
        filters={[
          { label: 'Type', options: [...new Set((rows || []).map((r) => r.type))], get: (r) => r.type },
          { label: 'Priority', options: ['High', 'Medium', 'Low'], get: (r) => r.priority },
        ]}
        columns={[
          { key: 'host', header: 'User', render: (r) => <Person name={r.host} size="sm" meta={r.username ? `@${r.username}` : undefined} /> },
          { key: 'userDisplayId', header: 'User ID', render: (r) => <span className="mono muted">{r.userDisplayId}</span> },
          { key: 'agency', header: 'Agency', render: (r) => r.agency === '—' ? <span className="muted">—</span> : <Tag>{r.agency}</Tag> },
          { key: 'agencyDisplayId', header: 'Agency ID', render: (r) => r.agencyDisplayId != null ? <span className="mono muted">{r.agencyDisplayId}</span> : <span className="muted">—</span> },
          { key: 'type', header: 'Type', render: (r) => <Tag>{r.type}</Tag> },
          { key: 'priority', header: 'Priority', render: (r) => <Badge tone={r.priority === 'High' ? 'danger' : r.priority === 'Medium' ? 'warning' : 'muted'}>{r.priority}</Badge> },
          { key: 'submitted', header: 'Submitted', sortable: true },
          statusCol(),
          {
            key: 'actions', header: 'Actions', render: (r) => r.status === 'Pending' ? (
              <div className="hstack" style={{ gap: 6 }}>
                <Button size="sm" variant="primary" onClick={() => setConfirming({ row: r, approve: true })}>Accept</Button>
                <Button size="sm" variant="danger" onClick={() => setConfirming({ row: r, approve: false })}>Reject</Button>
              </div>
            ) : <span className="muted" style={{ fontSize: 12 }}>By {r.reviewedBy}</span>,
          },
        ]}
        emptyText="No live requests."
      />
      {confirming && (
        <ConfirmDialog
          title={confirming.approve ? 'Approve this go-live request?' : 'Reject this go-live request?'}
          danger={!confirming.approve}
          busy={busy}
          confirmLabel={confirming.approve ? 'Approve' : 'Reject'}
          message={confirming.approve
            ? `${confirming.row.host} (@${confirming.row.username || '—'}) will become a host of ${confirming.row.agency === '—' ? 'no agency on file' : confirming.row.agency} (Agency ID ${confirming.row.agencyDisplayId ?? '—'}) and can start going live immediately. Make sure this is the agency they actually meant to join.`
            : `${confirming.row.host} (@${confirming.row.username || '—'})'s request to join ${confirming.row.agency === '—' ? 'no agency on file' : confirming.row.agency} will be rejected.`}
          onConfirm={decide}
          onClose={() => setConfirming(null)}
        />
      )}
    </AsyncView>
  )
}

function ActiveRooms() {
  return <ActiveRoomsGrid />
}

/* ------------------------------------------------------------------ Badge Management */
export function BadgeManagement() {
  const toast = useToast()
  const { data: rows, loading, error, reload } = useAsyncData(listBadges)
  const { data: people } = useAsyncData(profileOptions)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null)
  const [granting, setGranting] = useState(null)

  const fields = [
    { name: 'name', label: 'Badge name', required: true },
    { name: 'icon_url', label: 'Icon / animation file', type: 'image', accept: UPLOAD_ACCEPT, full: true,
      onUpload: (file) => uploadMedia('gift-assets', 'badges', file), hint: 'SVGA, MP4, GIF, WebP or PNG' },
    { name: 'criteria', label: 'Unlock criteria', full: true },
    { name: 'sort_order', label: 'Sort order', type: 'number' },
    { name: 'status', label: 'Status', type: 'select', options: BADGE_STATUSES.map(gOpt) },
  ]

  return (
    <>
      <PageHeader
        title="Badge Management"
        crumbs={['Home', 'Platform', 'Badges']}
        actions={<Button variant="primary" icon="plus" onClick={() => setAdding(true)}>Add Badge</Button>}
      />
      <AsyncView loading={loading} error={error} reload={reload}>
        <div className="gallery" style={{ marginBottom: 20 }}>
          {(rows || []).map((b) => (
            <div className="gallery__item" key={b.id}>
              <div className="gallery__preview"><MediaPreview url={b.iconUrl} emoji={b.emoji} size={22} /></div>
              <div className="gallery__meta">
                <div>
                  <div className="n">{b.name}</div>
                  <div className="muted" style={{ fontSize: 11 }}>{num(b.holders)} holders</div>
                </div>
                <StatusBadge value={b.status} />
              </div>
            </div>
          ))}
        </div>
        <DataTable
          rows={rows || []}
          searchKeys={['name', 'criteria', 'idShort']}
          filters={[{ label: 'Status', options: ['Active', 'Inactive'], get: (r) => r.status }]}
          columns={[
            { key: 'name', header: 'Badge', sortable: true, render: (r) => <span className="hstack" style={{ gap: 10 }}><MediaPreview url={r.iconUrl} emoji={r.emoji} size={20} /><b>{r.name}</b></span> },
            { key: 'criteria', header: 'Unlock criteria' },
            numCol('holders', 'Holders'),
            statusCol(),
          ]}
          rowActions={(r) => [
            { label: 'Edit', icon: 'edit', onClick: () => setEditing(r) },
            { label: 'Grant to user', icon: 'userPlus', onClick: () => setGranting(r) },
            r.status === 'Active'
              ? { label: 'Retire', icon: 'lock', onClick: async () => { await setBadgeStatus(r.id, 'inactive'); toast(`${r.name} retired`); reload() } }
              : { label: 'Activate', icon: 'check', onClick: async () => { await setBadgeStatus(r.id, 'active'); toast(`${r.name} active`); reload() } },
          ]}
          emptyText="No badges yet."
        />
      </AsyncView>
      {adding && (
        <EntityForm title="Add Badge" onClose={() => setAdding(false)} savedMessage="Badge created"
          onSubmit={async (v) => { await createBadge(v); reload() }}
          initial={{ status: 'active', sort_order: 0 }} fields={fields} />
      )}
      {editing && (
        <EntityForm title={`Edit — ${editing.name}`} onClose={() => setEditing(null)} savedMessage="Badge updated"
          onSubmit={async (v) => { await updateBadge(editing.id, v); reload() }}
          initial={{ name: editing.name, emoji: editing.emoji, icon_url: editing.iconUrl || '', criteria: editing.criteria === '—' ? '' : editing.criteria, sort_order: editing.sortOrder, status: editing.status.toLowerCase() }}
          fields={fields} />
      )}
      {granting && (
        <EntityForm title={`Grant "${granting.name}"`} onClose={() => setGranting(null)} savedMessage="Badge granted"
          onSubmit={async (v) => { await grantBadge(v.profile_id, granting.id); toast(`${granting.name} granted`); reload() }}
          fields={[{ name: 'profile_id', label: 'Recipient', type: 'select', options: people || [], required: true }]} />
      )}
    </>
  )
}

/* ------------------------------------------------------------------ Leaderboard Frame */
export function LeaderboardFrame() {
  const toast = useToast()
  const { data: rows, loading, error, reload } = useAsyncData(listLeaderboardFrames)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null)

  const fields = [
    { name: 'name', label: 'Frame name', required: true },
    { name: 'icon_url', label: 'Preview file', type: 'image', accept: UPLOAD_ACCEPT, full: true,
      onUpload: (file) => uploadMedia('gift-assets', 'leaderboard-frames', file), hint: 'SVGA, MP4, GIF, WebP or PNG' },
    { name: 'scope', label: 'Scope', type: 'select', options: LBF_SCOPES.map(gOpt), required: true },
    { name: 'period', label: 'Period', type: 'select', options: LBF_PERIODS.map(gOpt), required: true },
    { name: 'status', label: 'Status', type: 'select', options: LBF_STATUSES.map(gOpt) },
  ]

  return (
    <>
      <PageHeader
        title="Leaderboard Frame"
        crumbs={['Home', 'Platform', 'Leaderboard Frame']}
        actions={<Button variant="primary" icon="plus" onClick={() => setAdding(true)}>Add Frame</Button>}
      />
      <AsyncView loading={loading} error={error} reload={reload}>
        <div className="gallery" style={{ marginBottom: 20 }}>
          {(rows || []).map((f) => (
            <div className="gallery__item" key={f.id}>
              <div className="gallery__preview"><MediaPreview url={f.iconUrl} emoji={f.emoji} size={20} /></div>
              <div className="gallery__meta">
                <div><div className="n">{f.name}</div><div className="muted" style={{ fontSize: 11 }}>{f.scope} · {f.period}</div></div>
                <StatusBadge value={f.status} />
              </div>
            </div>
          ))}
        </div>
        <DataTable
          rows={rows || []}
          searchKeys={['name', 'scope', 'idShort']}
          filters={[
            { label: 'Scope', options: ['Global', 'Agency', 'Regional'], get: (r) => r.scope },
            { label: 'Period', options: ['Weekly', 'Monthly', 'Season'], get: (r) => r.period },
          ]}
          columns={[
            { key: 'name', header: 'Frame', sortable: true, render: (r) => <span className="hstack" style={{ gap: 10 }}><MediaPreview url={r.iconUrl} emoji={r.emoji} size={18} /><b>{r.name}</b></span> },
            { key: 'scope', header: 'Scope', render: (r) => <Tag>{r.scope}</Tag> },
            { key: 'period', header: 'Period' },
            statusCol(),
          ]}
          rowActions={(r) => [
            { label: 'Edit', icon: 'edit', onClick: () => setEditing(r) },
            r.status === 'Active'
              ? { label: 'Move to scheduled', icon: 'calendar', onClick: async () => { await setLeaderboardFrameStatus(r.id, 'scheduled'); toast(`${r.name} scheduled`); reload() } }
              : { label: 'Activate', icon: 'check', onClick: async () => { await setLeaderboardFrameStatus(r.id, 'active'); toast(`${r.name} active`); reload() } },
          ]}
          emptyText="No leaderboard frames yet."
        />
      </AsyncView>
      {adding && (
        <EntityForm title="Add Leaderboard Frame" onClose={() => setAdding(false)} savedMessage="Frame created"
          onSubmit={async (v) => { await createLeaderboardFrame(v); reload() }}
          initial={{ scope: 'global', period: 'weekly', status: 'active' }} fields={fields} />
      )}
      {editing && (
        <EntityForm title={`Edit — ${editing.name}`} onClose={() => setEditing(null)} savedMessage="Frame updated"
          onSubmit={async (v) => { await updateLeaderboardFrame(editing.id, v); reload() }}
          initial={{ name: editing.name, emoji: editing.emoji, icon_url: editing.iconUrl || '', scope: editing.scope.toLowerCase(), period: editing.period.toLowerCase(), status: editing.status.toLowerCase() }}
          fields={fields} />
      )}
    </>
  )
}

/* ------------------------------------------------------------------ Profile Frame */
export function ProfileFrame() {
  const toast = useToast()
  const { staffRole } = useAuth()
  // a locked frame can only be assigned by a Super Admin or Master (sabalive migration 20261031100000); only they can lock / unlock
  const canLock = isMasterRole(staffRole?.role)
  const { data: rows, loading, error, reload } = useAsyncData(listFrames)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null)

  const fields = [
    { name: 'name', label: 'Frame name', required: true },
    { name: 'icon_url', label: 'Preview file', type: 'image', accept: UPLOAD_ACCEPT, full: true,
      onUpload: (file) => uploadMedia('gift-assets', 'frames', file), hint: 'SVGA, MP4, GIF, WebP or PNG' },
    { name: 'unlock_type', label: 'Unlock type', type: 'select', options: FRAME_UNLOCK_TYPES.map(gOpt), required: true },
    { name: 'unlock_value', label: 'Unlock value (level / coins)', type: 'number' },
    { name: 'price_coins', label: 'Price (coins)', type: 'number' },
    { name: 'sort_order', label: 'Sort order', type: 'number' },
    { name: 'status', label: 'Status', type: 'select', options: FRAME_STATUSES.map(gOpt) },
    ...(canLock ? [{ name: 'locked', label: 'Locked', type: 'toggle', hint: 'While locked, only a Super Admin or Master can assign this frame to a user. Other panels cannot.' }] : []),
  ]

  return (
    <>
      <PageHeader
        title="Profile Frame"
        crumbs={['Home', 'Platform', 'Profile Frame']}
        actions={<Button variant="primary" icon="plus" onClick={() => setAdding(true)}>Add Frame</Button>}
      />
      <AsyncView loading={loading} error={error} reload={reload}>
        <div className="gallery" style={{ marginBottom: 20 }}>
          {(rows || []).map((f) => (
            <div className="gallery__item" key={f.id}>
              <div className="gallery__preview"><MediaPreview url={f.iconUrl} emoji={f.emoji} size={20} /></div>
              <div className="gallery__meta">
                <div><div className="n">{f.name}</div><div className="muted" style={{ fontSize: 11 }}>{f.unlock} · {num(f.owners)} owners{f.locked ? ' · 🔒 locked' : ''}</div></div>
                <StatusBadge value={f.status} />
              </div>
            </div>
          ))}
        </div>
        <DataTable
          rows={rows || []}
          searchKeys={['name', 'unlock', 'idShort']}
          filters={[{ label: 'Unlock', options: [...new Set((rows || []).map((f) => f.unlock))], get: (r) => r.unlock }]}
          columns={[
            { key: 'name', header: 'Frame', sortable: true, render: (r) => <span className="hstack" style={{ gap: 10 }}><MediaPreview url={r.iconUrl} emoji={r.emoji} size={18} /><b>{r.name}</b>{r.locked && <span title="Locked: only a Super Admin or Master can assign it">🔒</span>}</span> },
            { key: 'unlock', header: 'Unlock', render: (r) => <Tag>{r.unlock}</Tag> },
            numCol('price', 'Price (coins)'),
            numCol('owners', 'Owners'),
            statusCol(),
          ]}
          rowActions={(r) => [
            { label: 'Edit', icon: 'edit', onClick: () => setEditing(r) },
            ...(canLock ? [{ label: r.locked ? 'Unlock' : 'Lock (Super / Master only)', icon: 'lock', onClick: async () => {
              try { await updateFrame(r.id, { locked: !r.locked }); toast(r.locked ? `${r.name} unlocked` : `${r.name} locked`); reload() }
              catch (e) { toast(e.message || 'Could not change the lock') }
            } }] : []),
            r.status === 'Active'
              ? { label: 'Move to draft', icon: 'lock', onClick: async () => { await setFrameStatus(r.id, 'draft'); toast(`${r.name} moved to draft`); reload() } }
              : { label: 'Publish', icon: 'externalLink', onClick: async () => { await setFrameStatus(r.id, 'active'); toast(`${r.name} published`); reload() } },
          ]}
          emptyText="No profile frames yet."
        />
      </AsyncView>
      {adding && (
        <EntityForm title="Add Profile Frame" onClose={() => setAdding(false)} savedMessage="Frame created"
          onSubmit={async (v) => { await createFrame(v); reload() }}
          initial={{ unlock_type: 'free', unlock_value: 0, price_coins: 0, sort_order: 0, status: 'active' }} fields={fields} />
      )}
      {editing && (
        <EntityForm title={`Edit — ${editing.name}`} onClose={() => setEditing(null)} savedMessage="Frame updated"
          onSubmit={async (v) => { await updateFrame(editing.id, v); reload() }}
          initial={{ name: editing.name, emoji: editing.emoji, icon_url: editing.iconUrl || '', unlock_type: editing.unlockType.toLowerCase(), unlock_value: editing.unlockValue, price_coins: editing.price, sort_order: editing.sortOrder, status: editing.status.toLowerCase() , ...(canLock ? { locked: editing.locked } : {}) }}
          fields={fields} />
      )}
    </>
  )
}

/* ------------------------------------------------------------------ Lucky Box (real: lucky_box_config + wallet_ledger) */
/* Every live of the last 7 days and what its Lucky Box did — the answer to "I stayed live and got nothing". Older lives
   drop off by themselves (the server only returns 7 days). */
export function LuckyBoxLives({ lives, loading, error, reload, duration, reward, onPaid }) {
  const toast = useToast()
  const [paying, setPaying] = useState(null) // the live being confirmed for Pay now
  const [busy, setBusy] = useState(false)
  const payNow = async () => {
    setBusy(true)
    try {
      const r = await payLuckyBoxNow(paying.id)
      toast(`${num(r?.diamonds ?? reward ?? 0)} diamonds paid to ${paying.host}`)
      setPaying(null)
      onPaid?.()
    } catch (e) {
      toast(e.message || 'Could not pay')
    } finally {
      setBusy(false)
    }
  }
  const rows = lives || []
  const reached = rows.filter((r) => ['paid', 'pulled_back', 'audio_room', 'cooldown', 'eligible_unpaid'].includes(r.result))
  const count = (k) => rows.filter((r) => r.result === k).length
  const needsUpdate = /lucky_box_history|schema cache|does not exist/i.test(String(error?.message || error || ''))
  return (
    <Card
      title="Live history — last 7 days"
      sub={`Every live of the last 7 days and whether its box opened, with the reason when it didn't. Older lives drop off on their own.${duration ? ` The box needs ${duration} unbroken minutes in a video live.` : ''}`}
      className="mb-16"
      action={<Button size="sm" icon="refresh" onClick={reload}>Refresh</Button>}
    >
      {needsUpdate ? (
        <div className="card__body muted" style={{ fontSize: 13 }}>This needs the database update <code>20261014100000_lucky_box_history</code>, which has not been applied yet.</div>
      ) : (
        <AsyncView loading={loading} error={error} reload={reload}>
          <div className="card__body">
            <div className="hstack wrap" style={{ gap: 8, marginBottom: 12 }}>
              <Badge tone="muted">{rows.length} lives</Badge>
              <Badge tone="muted">{reached.length} reached the box</Badge>
              <Badge tone="success">{count('paid')} paid</Badge>
              <Badge tone="violet">{count('audio_room')} audio rooms (never earn it)</Badge>
              <Badge tone="warning">{count('cooldown')} in cooldown</Badge>
              <Badge tone="danger">{count('eligible_unpaid')} not paid but should have been</Badge>
            </div>
          </div>
          <DataTable
            rows={rows}
            pageSize={10}
            searchKeys={['host', 'username', 'displayId']}
            searchPlaceholder="Search by host or ID…"
            tabs={[
              { label: 'All', value: 'all', filter: () => true },
              { label: 'Paid', value: 'p', filter: (r) => r.result === 'paid' || r.result === 'pulled_back' },
              { label: 'Audio rooms', value: 'a', filter: (r) => r.result === 'audio_room' },
              { label: 'Cooldown', value: 'c', filter: (r) => r.result === 'cooldown' },
              { label: 'Not paid — should have', value: 'u', filter: (r) => r.result === 'eligible_unpaid' },
              { label: 'Too short / in progress', value: 's', filter: (r) => r.result === 'too_short' || r.result === 'in_progress' },
            ]}
            columns={[
              personCol('host', 'username'),
              { key: 'displayId', header: 'User ID', render: (r) => <span className="mono muted">{r.displayId}</span> },
              { key: 'mode', header: 'Type', render: (r) => <Tag>{r.mode}</Tag> },
              { key: 'startedAt', header: 'Started', sortable: true, render: (r) => <div>{r.started}<div className="muted" style={{ fontSize: 12 }}>{r.when}</div></div> },
              { key: 'minutes', header: 'Live time', sortable: true, align: 'right', render: (r) => <span className="mono">{r.minutes} min</span> },
              { key: 'result', header: 'Result', render: (r) => {
                const m = LB_RESULTS[r.result] || { label: r.result, tone: 'muted', hint: '' }
                return (
                  <div title={m.hint}>
                    <Badge tone={m.tone}>{m.label}</Badge>
                    {r.result === 'cooldown' && (r.restHours != null
                      ? <div className="muted" style={{ fontSize: 12 }}>last paid {r.restHours} h earlier</div>
                      : <div className="muted" style={{ fontSize: 12 }}>already got a box that India day</div>)}
                    {r.reward != null && <div className="muted" style={{ fontSize: 12 }}>{num(r.reward)} diamonds</div>}
                  </div>
                )
              } },
            ]}
            rowActions={(r) => (r.result === 'eligible_unpaid' ? [{ label: 'Pay now', icon: 'coins', onClick: () => setPaying(r) }] : [])}
            emptyText="No lives in the last 7 days."
          />
        </AsyncView>
      )}
      {paying && (
        <ConfirmDialog
          title={`Pay ${reward != null ? num(reward) + ' ' : ''}diamonds to ${paying.host}?`}
          busy={busy}
          confirmLabel="Pay now"
          message={`${paying.host}'s live on ${paying.started} ran ${paying.minutes} minutes and met every Lucky Box rule but was never paid. This pays the reward once, the host gets the usual "Lucky Box" notification, and you can pull it back later. The database re-checks the rules and refuses if anything doesn't hold.`}
          onConfirm={payNow}
          onClose={() => setPaying(null)}
        />
      )}
    </Card>
  )
}

/* One box per host per IST day is fine; every further box that day can be taken back at once. Preview first, then confirm. Hosts who no
   longer hold the diamonds are skipped by the database and listed afterwards (nothing is ever taken below zero). */
const EXTRAS_FROM = '2026-10-09' // the clean-up window starts when the cooldown was left at 0
const istToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
export function LuckyBoxExtras({ onDone }) {
  const toast = useToast()
  const [from, setFrom] = useState(EXTRAS_FROM)
  const [to, setTo] = useState(istToday())
  const [rows, setRows] = useState(null) // null = not previewed yet
  const [asked, setAsked] = useState(null) // the window that was previewed
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)

  const preview = async () => {
    setLoading(true); setError(''); setResult(null)
    try { setRows(await listExtraLuckyBoxes(from, to)); setAsked({ from, to }) }
    catch (e) { setRows(null); setError(e.message || 'Could not load the preview') }
    finally { setLoading(false) }
  }
  const run = async () => {
    setBusy(true)
    try {
      const r = await pullBackExtraLuckyBoxes(asked.from, asked.to)
      setResult(r)
      toast(`${num(r?.pulled || 0)} boxes pulled back (${num(r?.diamonds || 0)} diamonds from ${num(r?.hosts || 0)} hosts)`)
      setConfirming(false)
      setRows(await listExtraLuckyBoxes(asked.from, asked.to))
      onDone?.()
    } catch (e) {
      toast(e.message || 'Could not pull back')
      setConfirming(false)
    } finally {
      setBusy(false)
    }
  }
  const list = rows || []
  const doable = list.filter((r) => r.canCover)
  const stuck = list.filter((r) => !r.canCover)
  const doableDiamonds = doable.reduce((t, r) => t + r.diamonds, 0)
  const hostCount = new Set(doable.map((r) => r.hostId)).size
  const stale = asked && (asked.from !== from || asked.to !== to)
  return (
    <Card
      title="Extra boxes in one day"
      sub="One Lucky Box per host per day (India time) is fine. This lists every further box a host got on the same day, and takes them back; the first box of each day stays."
      className="mb-16"
    >
      <div className="card__body">
        <div className="hstack wrap" style={{ gap: 12, alignItems: 'flex-end', marginBottom: 12 }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>From (day)</label>
            <input className="input" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>To (day, included)</label>
            <input className="input" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </div>
          <Button icon={loading ? 'refresh' : 'search'} disabled={loading || !from || !to} onClick={preview}>{loading ? 'Loading…' : 'Preview'}</Button>
        </div>
        {error && <div className="badge badge--danger" style={{ width: '100%', justifyContent: 'flex-start', marginBottom: 12 }}>{error}</div>}
        {rows && (
          <>
            <div className="hstack wrap" style={{ gap: 8, marginBottom: 12 }}>
              <Badge tone="warning">{num(doable.length)} extra boxes to pull back</Badge>
              <Badge tone="muted">{num(doableDiamonds)} diamonds</Badge>
              <Badge tone="muted">{num(hostCount)} hosts</Badge>
              {stuck.length > 0 && <Badge tone="danger">{num(stuck.length)} cannot be pulled back (diamonds already spent)</Badge>}
            </div>
            {stale && <div className="hint" style={{ marginBottom: 10 }}>The dates changed since this preview — press Preview again before pulling back.</div>}
            <div className="hstack" style={{ marginBottom: 12 }}>
              <Button variant="danger" icon="refresh" disabled={!doable.length || stale || busy} onClick={() => setConfirming(true)}>
                {`Pull back ${num(doable.length)} extra boxes…`}
              </Button>
            </div>
          </>
        )}
        {result && (
          <div className="hint" style={{ marginBottom: 12 }}>
            Done: {num(result.pulled)} boxes ({num(result.diamonds)} diamonds) taken back from {num(result.hosts)} hosts.
            {(result.skipped || []).length > 0 && ` Skipped because the diamonds were already spent: ${result.skipped.map((x) => `${x.host} (${num(x.diamonds)})`).join(', ')}.`}
          </div>
        )}
      </div>
      {rows && (
        <DataTable
          rows={list}
          pageSize={10}
          searchKeys={['host', 'username', 'displayId']}
          searchPlaceholder="Search by host or ID…"
          columns={[
            personCol('host', 'username'),
            { key: 'displayId', header: 'User ID', render: (r) => <span className="mono muted">{r.displayId}</span> },
            { key: 'day', header: 'Day', sortable: true, render: (r) => <span>{r.day}<div className="muted" style={{ fontSize: 12 }}>{r.winsThatDay} boxes that day</div></span> },
            { key: 'wonAt', header: 'Won', sortable: true, render: (r) => r.won },
            numCol('diamonds', 'Diamonds'),
            numCol('balance', 'Host holds now'),
            { key: 'canCover', header: 'Status', render: (r) => (r.canCover ? <span className="muted">Can pull back</span> : <Badge tone="danger">Spent</Badge>) },
          ]}
          emptyText="No extra boxes in these days."
        />
      )}
      {confirming && (
        <ConfirmDialog
          title={`Pull back ${num(doable.length)} extra boxes (${num(doableDiamonds)} diamonds)?`}
          danger
          busy={busy}
          confirmLabel="Pull back now"
          message={`Takes ${num(doableDiamonds)} diamonds back from ${num(hostCount)} hosts for ${asked?.from} to ${asked?.to}. Each host keeps the first box of every day. Every host is told per box that an admin reclaimed the diamonds, and each one is written to the audit log with your name. A host who has already spent the diamonds is skipped. This cannot be undone from here.`}
          onConfirm={run}
          onClose={() => setConfirming(false)}
        />
      )}
    </Card>
  )
}

export function LuckyBox() {
  const toast = useToast()
  const { data: config, loading: configLoading, error: configError, reload: reloadConfig } = useAsyncData(getLuckyBoxConfig)
  const { data: lives, loading: livesLoading, error: livesError, reload: reloadLives } = useAsyncData(listLuckyBoxLives)
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [monthTick, setMonthTick] = useState(0) // bumps when something below changes the rewards, so the month card reads again
  const reloadHistory = () => setMonthTick((t) => t + 1)
  const v = form || config || {}
  const set = (k, val) => setForm({ ...(form || config), [k]: val })

  const save = async () => {
    setBusy(true)
    try {
      await updateLuckyBoxConfig({ duration_minutes: v.duration_minutes, reward_diamonds: v.reward_diamonds, cooldown_hours: v.cooldown_hours, cooldown_mode: v.cooldown_mode })
      toast('Lucky Box settings saved')
      setForm(null)
      reloadConfig()
    } catch (e) {
      toast(e.message || 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader title="Lucky Box" crumbs={['Home', 'Platform', 'Lucky Box']} />
      <Card title="Reward settings" sub="A host who stays continuously live for this long in one video stream gets a one-time diamond reward — checked automatically every minute. Audio rooms never earn it." className="mb-16">
        <AsyncView loading={configLoading} error={configError} reload={reloadConfig}>
          <div className="form-grid">
            <div className="field">
              <label>Duration required (minutes)</label>
              <input className="input" type="number" min="1" value={v.duration_minutes ?? ''} onChange={(e) => set('duration_minutes', e.target.value)} />
            </div>
            <div className="field">
              <label>Reward (diamonds)</label>
              <input className="input" type="number" min="1" value={v.reward_diamonds ?? ''} onChange={(e) => set('reward_diamonds', e.target.value)} />
            </div>
            <div className="field">
              <label>Cooldown</label>
              <select className="input" value={v.cooldown_mode || 'ist_day'} onChange={(e) => set('cooldown_mode', e.target.value)}>
                {COOLDOWN_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
              {(v.cooldown_mode || 'ist_day') === 'ist_day'
                ? <span className="hint">One box per host per India (IST) calendar day; the day resets at midnight IST. The day is the one the box opens on (live start + the duration above), so a live that starts at 23:30 opens its box on the next day. A host who already has a box that day gets none from a restart or a second live. Pulling a reward back does not free the day.</span>
                : <span className="hint">A host who was paid in the last this-many hours (below) is not paid again, even by a new live (a live that drops and restarts counts as the same stretch). Pulling a reward back does not reset it.</span>}
            </div>
            {(v.cooldown_mode || 'ist_day') === 'hours' && (
              <div className="field">
                <label>Cooldown (hours)</label>
                <input className="input" type="number" min="0" max="720" step="1" value={v.cooldown_hours ?? ''} onChange={(e) => set('cooldown_hours', e.target.value)} />
                <span className="hint">0 = no cooldown at all.</span>
              </div>
            )}
          </div>
          <div className="hstack" style={{ marginTop: 14 }}>
            <Button variant="primary" icon={busy ? 'refresh' : 'check'} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button>
          </div>
        </AsyncView>
      </Card>
      <LuckyBoxLives lives={lives} loading={livesLoading} error={livesError} reload={reloadLives} duration={v.duration_minutes} reward={v.reward_diamonds} onPaid={() => { reloadLives(); reloadHistory() }} />
      <LuckyBoxExtras onDone={reloadHistory} />
      <LuckyBoxMonth reloadKey={monthTick} onChanged={reloadLives} />
    </>
  )
}

/* ------------------------------------------------------------------ Salary (real: salary_payments) */
const SALARY_ROLE_OPTS = SALARY_ROLES.map((r) => ({ value: r, label: r.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') }))

export function Salary() {
  const toast = useToast()
  const { staffRole, can } = useAuth()
  const canExport = can('export_data')
  const [tab, setTab] = useState('payslips') // payslips | report | slabs
  const canEditSlabs = staffRole?.role === 'admin' || staffRole?.role === 'super_admin'
  const { data: rows, loading, error, reload } = useAsyncData(listSalary)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null)
  const all = rows || []
  const userFilter = useSalaryUser(all) // the User dropdown: the payslips of one person
  const list = userFilter.shown

  const setStatus = async (r, status) => {
    try { await setSalaryStatus(r.id, status); toast(`${r.payee} → ${status.replace('_', ' ')}`); reload() }
    catch (e) { toast(e.message || 'Could not update') }
  }

  const salaryFields = (opts) => [
    { name: 'payee_id', label: 'Payee', type: 'picker', required: true, onSearch: searchProfileOptions, placeholder: 'Search by User ID, name or username…' },
    { name: 'role', label: 'Role', type: 'select', required: true, options: SALARY_ROLE_OPTS },
    { name: 'agency_id', label: 'Agency', type: 'select', options: opts?.agencies || [] },
    { name: 'period', label: 'Period', required: true, placeholder: 'e.g. Sep 2026' },
    { name: 'base_amount', label: 'Base (USD)', type: 'number', required: true, step: 0.01 },
    { name: 'bonus_amount', label: 'Bonus (USD)', type: 'number', step: 0.01 },
    { name: 'deductions', label: 'Deductions (USD)', type: 'number', step: 0.01 },
  ]

  return (
    <>
      <PageHeader
        title="Salary"
        crumbs={['Home', 'Monetisation', 'Salary']}
        actions={tab === 'payslips' ? <>
          <ExportButtons show={canExport} disabled={!list.length} onExport={(f) => exportPayslips(f, list)} />
          <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>New Payslip</Button>
        </> : null}
      />
      <div className="mb-16"><PillTabs tabs={SALARY_TABS} value={tab} onChange={setTab} /></div>
      {tab === 'report' && <SalaryReport onAssigned={reload} />}
      {tab === 'slabs' && <SalarySlabs canEdit={canEditSlabs} />}
      {tab === 'payslips' && <AsyncView loading={loading} error={error} reload={reload}>
        <div className="hstack wrap" style={{ gap: 12, alignItems: 'flex-end', marginBottom: 12 }}>
          <SalaryUserPicker filter={userFilter} />
        </div>
        <SalaryUserNote filter={userFilter} />
        <StatGrid stats={[
          { key: 'Payslips', value: String(list.length), icon: 'users', tile: 'tile-purple' },
          { key: 'Gross', value: usd(list.reduce((s, r) => s + r.base + r.bonus, 0)), icon: 'dollar', tile: 'tile-green' },
          { key: 'Net payable', value: usd(list.reduce((s, r) => s + r.net, 0)), icon: 'wallet', tile: 'tile-blue' },
          { key: 'On hold', value: String(list.filter((r) => r.status === 'On Hold').length), icon: 'lock', tile: 'tile-red' },
        ]} />
        <div className="mt-16">
          <DataTable
            rows={list}
            searchKeys={[...SALARY_SEARCH_KEYS, 'idShort']}
            searchPlaceholder={SALARY_SEARCH_HINT}
            tabs={[
              { label: 'All', value: 'all', filter: () => true },
              { label: 'Processing', value: 'pr', filter: (r) => r.status === 'Processing' },
              { label: 'Paid', value: 'p', filter: (r) => r.status === 'Paid' },
              { label: 'On Hold', value: 'h', filter: (r) => r.status === 'On Hold' },
            ]}
            filters={[
              { label: 'Role', options: ['Host', 'Sub Admin', 'Agency Manager'], get: (r) => r.role },
              { label: 'Period', options: [...new Set(all.map((r) => r.period))], get: (r) => r.period },
            ]}
            columns={[
              personCol('payee'),
              { key: 'displayId', header: 'User ID', sortable: true, render: (r) => <span className="mono">{r.displayId ?? '—'}</span> },
              { key: 'role', header: 'Role', render: (r) => <Tag>{r.role}</Tag> },
              { key: 'agency', header: 'Agency', sortable: true, render: (r) => <span>{r.agencyCode != null && <span className="mono muted">{r.agencyCode} · </span>}{r.agency}</span> },
              adminCol('subAdmin', 'Sub Admin'),
              adminCol('countryAdmin', 'Country Admin'),
              adminCol('globalAdmin', 'Global Admin'),
              { key: 'period', header: 'Period', sortable: true },
              moneyCol('base', 'Base'),
              moneyCol('bonus', 'Bonus'),
              moneyCol('deductions', 'Deductions'),
              moneyCol('net', 'Net pay'),
              { key: 'paidAt', header: 'Paid on' },
              statusCol(),
            ]}
            rowActions={(r) => [
              { label: 'Edit amounts', icon: 'edit', onClick: () => setEditing(r) },
              { sep: true },
              ...(r.status !== 'Paid' ? [{ label: 'Mark paid', icon: 'check', onClick: () => setStatus(r, 'paid') }] : []),
              ...(r.status !== 'On Hold' ? [{ label: 'Put on hold', icon: 'lock', onClick: () => setStatus(r, 'on_hold') }] : []),
              ...(r.status !== 'Processing' ? [{ label: 'Back to processing', icon: 'refresh', onClick: () => setStatus(r, 'processing') }] : []),
            ]}
            emptyText="No payslips yet. Create one with “New Payslip”, or use Monthly report → Assign Salary Reward."
          />
        </div>
      </AsyncView>}

      {adding && <SalaryDrawer title="New Payslip" fieldsFor={salaryFields} onClose={() => setAdding(false)}
        onSubmit={async (v) => { await createSalaryPayment(v); reload() }} savedMessage="Payslip created" />}
      {editing && <SalaryDrawer title={`Edit — ${editing.payee}`} fieldsFor={salaryFields} onClose={() => setEditing(null)}
        onSubmit={async (v) => { await updateSalaryPayment(editing.id, v); reload() }} savedMessage="Payslip updated"
        initial={{
          period: editing.period, role: editing.role.toLowerCase().replace(' ', '_'),
          base_amount: editing.base, bonus_amount: editing.bonus, deductions: editing.deductions,
        }} lockPickers />}
    </>
  )
}

function SalaryDrawer({ title, fieldsFor, onClose, onSubmit, savedMessage, initial, lockPickers }) {
  // the payee is searched in the database as you type (User ID, name or username), so nobody has to be loaded up front
  const { data: opts } = useAsyncData(async () => ({ agencies: await agencyOptions() }))
  let fields = fieldsFor(opts)
  if (lockPickers) fields = fields.filter((f) => f.name !== 'payee_id' && f.name !== 'agency_id')
  return <EntityForm title={title} onClose={onClose} onSubmit={onSubmit} savedMessage={savedMessage} initial={initial} fields={fields} />
}

/* ------------------------------------------------------------------ Reports & Analytics */
export function Reports() {
  const { data: reports, loading, error, reload } = useAsyncData(loadReports)
  return (
    <>
      <PageHeader
        title="Reports & Analytics"
        crumbs={['Home', 'Monetisation', 'Reports']}
        actions={<Button icon="refresh" onClick={reload}>Refresh</Button>}
      />
      <AsyncView loading={loading} error={error} reload={reload}>
        {reports && <ReportsBody reports={reports} />}
      </AsyncView>
    </>
  )
}

function ReportsBody({ reports }) {
  const hasChannels = reports.channelSplit.length > 0
  return (
    <>
      <div className="grid cols-4">
        {reports.kpis.map((k) => (
          <div className="stat" key={k.k}>
            <div className="stat__label">{k.k}</div>
            <div className="stat__value">{k.v}</div>
            <div className={`stat__delta ${k.dir}`}><Icon name={k.dir === 'up' ? 'arrowUp' : 'arrowDown'} size={13} />{k.d}% <span className="since">vs prev 30d</span></div>
          </div>
        ))}
      </div>
      <div className="grid dash mt-16">
        <Card title="Revenue by month" sub="Successful coin purchases (₹), last 12 months">
          <BarChart series={reports.revenueByMonth} categories={reports.months} color="#7c3aed" height={280} label="₹" />
        </Card>
        <Card title="Recharge channel split" sub="Share of ₹ by payment method">
          {hasChannels ? (
            <>
              <DonutChart data={reports.channelSplit} centerLabel="Share %" height={200} />
              <div className="legend mt-16">
                {reports.channelSplit.map((s) => (
                  <div className="legend__row" key={s.label}>
                    <span className="sw" style={{ background: s.color }} />
                    <span className="lbl">{s.label}</span><span className="val">{s.value}%</span>
                  </div>
                ))}
              </div>
            </>
          ) : <div className="card__body"><span className="muted">No successful purchases yet.</span></div>}
        </Card>
      </div>
      <div className="grid cols-2 mt-16">
        <Card title="Coins gifted by month" sub="gift_transactions, last 12 months">
          <BarChart series={reports.coinsGiftedByMonth} categories={reports.months} color="#ec4899" height={220} label="Coins" />
        </Card>
        <Card title="New users" sub="Weekly, last 8 weeks">
          <AreaChart series={reports.newUsersWeekly} categories={reports.weekLabels} color="#22a06b" height={220} label="New users" />
        </Card>
      </div>
      <div className="grid cols-2 mt-16">
        <Card title="Live hours" sub="Weekly total, last 8 weeks">
          <AreaChart series={reports.liveHoursWeekly} categories={reports.weekLabels} color="#3b82f6" height={220} label="Hours" />
        </Card>
        <Card title="Top gifters" sub="By coins sent, last 12 months" flush>
          <DataTable
            rows={reports.gifterBoard}
            columns={[
              { key: 'rank', header: '#', render: (r) => <b>{r.rank}</b> },
              { key: 'name', header: 'User', render: (r) => <Person name={r.name} size="sm" /> },
              numCol('coins', 'Coins sent'),
            ]}
            emptyText="No gifts recorded yet."
          />
        </Card>
      </div>
      <div className="grid cols-2 mt-16">
        <Card title="Top hosts" sub="By coins received, last 12 months" flush>
          <DataTable
            rows={reports.hostBoard}
            columns={[
              { key: 'rank', header: '#', render: (r) => <b>{r.rank}</b> },
              { key: 'name', header: 'Host', render: (r) => <Person name={r.name} size="sm" /> },
              numCol('coins', 'Coins received'),
            ]}
            emptyText="No gifts recorded yet."
          />
        </Card>
        <Card title="12-month totals">
          <div className="card__body">
            <KV rows={[
              ['Revenue', `₹${reports.totals.revenue12mo.toLocaleString('en-IN')}`],
              ['Coins gifted', reports.totals.coinsGifted12mo.toLocaleString('en-US')],
              ['New users', reports.totals.newUsers12mo.toLocaleString('en-US')],
              ['Live streams', reports.totals.streams12mo.toLocaleString('en-US')],
            ]} />
          </div>
        </Card>
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ System Management (master-level, lighter) */
export function SystemManagement() {
  const toast = useToast()
  return (
    <>
      <PageHeader
        title="System Management"
        crumbs={['Home', 'Platform', 'System Management']}
        actions={<Button icon="refresh" onClick={() => toast('Cache cleared')}>Clear cache</Button>}
      />
      <SystemKpis />
      <div className="grid cols-2 mt-16">
        <Card title="Feature flags">
          {['New wallet UI', 'AI moderation v2', 'Guest checkout', 'Story replies', 'Regional leaderboards'].map((f, i) => (
            <div className="toggle-row" key={f}>
              <div><div className="t-title">{f}</div><div className="t-desc">Rollout: {[100, 25, 0, 60, 10][i]}% of users</div></div>
              <label className="toggle"><input type="checkbox" defaultChecked={[100, 25, 0, 60, 10][i] > 0} /><span className="track" /><span className="thumb" /></label>
            </div>
          ))}
        </Card>
        <Card title="Maintenance actions">
          <div className="vstack" style={{ gap: 10 }}>
            {[
              ['Rebuild search index', 'search'],
              ['Recompute leaderboards', 'trophy'],
              ['Flush CDN cache', 'globe'],
              ['Re-sync payment ledger', 'wallet'],
              ['Export full audit log', 'download'],
            ].map(([label, icon]) => (
              <button key={label} className="btn btn--ghost" style={{ justifyContent: 'flex-start' }} onClick={() => toast(`${label} queued`)}>
                <Icon name={icon} size={16} /> {label}
              </button>
            ))}
          </div>
        </Card>
      </div>
    </>
  )
}
