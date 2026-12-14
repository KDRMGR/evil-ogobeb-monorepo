import { useState } from 'react'
import { StatGrid, AsyncView } from '../_templates.jsx'
import { Card, Button, StatusBadge, PillTabs, useToast, ConfirmDialog } from '../../components/ui.jsx'
import { personCol, numCol } from '../../components/cells.jsx'
import DataTable from '../../components/DataTable.jsx'
import ExportButtons from '../../components/ExportButtons.jsx'
import { exportRows } from '../../lib/export.js'
import { useAsyncData } from '../../lib/useAsync.js'
import { useAuth } from '../../lib/auth.jsx'
import { listLuckyBoxMonthPeople, listLuckyBoxMonthRewards, pullBackLuckyBox } from '../../lib/luckyBox.js'
import { monthOptions, monthLabel, monthTotals, PEOPLE_COLUMNS, REWARD_COLUMNS } from '../../lib/luckyBoxMonth.js'

const num = (n) => Number(n || 0).toLocaleString('en-US')

/* Lucky Box rewards month by month, in India time: who got how much, and every win with its date and exact time. "By person" adds a person's month up; "Every reward" lists
   each win (click a person to see only theirs) and is where a win can be pulled back. Replaces the old "newest 500 wins" list. */
export default function LuckyBoxMonth({ reloadKey = 0, onChanged }) {
  const toast = useToast()
  const { can } = useAuth()
  const options = monthOptions()
  const [month, setMonth] = useState(options[0].value)
  const [tab, setTab] = useState('people') // people | rewards
  const [person, setPerson] = useState(null) // the person whose wins are shown in "Every reward"
  const [pulling, setPulling] = useState(null)
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)

  const people = useAsyncData(() => listLuckyBoxMonthPeople(month), [month, reloadKey, version])
  const rewards = useAsyncData(() => (tab === 'rewards' ? listLuckyBoxMonthRewards(month, person?.displayId) : Promise.resolve(null)), [month, tab, person?.displayId, reloadKey, version])
  const totals = monthTotals(people.data)

  const refresh = () => setVersion((v) => v + 1)
  const pullBack = async () => {
    setBusy(true)
    try {
      await pullBackLuckyBox(pulling.id)
      toast(`${num(pulling.diamonds)} diamonds pulled back from ${pulling.user}`)
      setPulling(null)
      refresh()
      onChanged?.()
    } catch (e) {
      toast(e.message || 'Could not pull back')
    } finally {
      setBusy(false)
    }
  }

  const showPerson = (p) => { setPerson(p); setTab('rewards') }
  const canExport = can('export_data')
  const exportPeople = (format) => exportRows(format, `lucky-box-people-${month}`, PEOPLE_COLUMNS, people.data || [], `Lucky Box ${month}`)
  const exportWins = (format) => exportRows(format, `lucky-box-rewards-${month}${person ? `-${person.displayId}` : ''}`, REWARD_COLUMNS, rewards.data || [], `Lucky Box ${month}`)

  return (
    <Card
      title="Rewards by month"
      sub="Every Lucky Box win in the month you pick, in India time: who got it, the date and the exact time. Pulled-back wins are marked and are not counted in 'Net kept'."
      className="mb-16"
      action={<Button size="sm" icon="refresh" onClick={refresh}>Refresh</Button>}
    >
      <div className="card__body">
        <div className="hstack" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
          <div className="field" style={{ margin: 0 }}>
            <label>Month</label>
            <select className="input" value={month} onChange={(e) => { setMonth(e.target.value); setPerson(null) }}>
              {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <PillTabs
            value={tab}
            onChange={(v) => { setTab(v); if (v === 'people') setPerson(null) }}
            tabs={[{ value: 'people', label: 'By person' }, { value: 'rewards', label: 'Every reward' }]}
          />
        </div>

        <AsyncView loading={people.loading} error={people.error} reload={people.reload}>
          <StatGrid stats={[
            { key: 'People who won', value: num(totals.people), icon: 'users', tile: 'tile-blue' },
            { key: 'Wins', value: num(totals.wins), icon: 'gift', tile: 'tile-purple' },
            { key: 'Diamonds won', value: num(totals.won), icon: 'star', tile: 'tile-green' },
            { key: 'Pulled back', value: num(totals.pulled), icon: 'refresh', tile: 'tile-orange' },
            { key: 'Net kept', value: num(totals.net), icon: 'check', tile: 'tile-green' },
          ]} />
        </AsyncView>
      </div>

      {tab === 'people' ? (
        <div className="card__body" style={{ paddingTop: 0 }}>
          <div className="hstack" style={{ marginBottom: 8, alignItems: 'center' }}>
            <b style={{ fontSize: 13.5 }}>{monthLabel(month)}</b>
            <span className="muted" style={{ fontSize: 12.5, marginLeft: 8 }}>Click a person to see each of their wins with its date and time.</span>
            <div className="grow" />
            <ExportButtons show={canExport} disabled={!(people.data || []).length} label="Export" onExport={exportPeople} />
          </div>
          <AsyncView loading={people.loading} error={people.error} reload={people.reload}>
            <DataTable
              rows={people.data || []}
              pageSize={25}
              onRowClick={showPerson}
              searchKeys={['user', 'username', 'displayId']}
              searchPlaceholder="Search by name, username or User ID…"
              columns={[
                personCol('user', 'username'),
                { key: 'displayId', header: 'User ID', render: (r) => <span className="mono muted">{r.displayId}</span> },
                numCol('wins', 'Wins'),
                numCol('won', 'Diamonds won'),
                numCol('pulled', 'Pulled back'),
                numCol('net', 'Net kept'),
                { key: 'lastAt', header: 'Last win', sortable: true, render: (r) => <span>{r.last.date} <span className="muted">{r.last.time}</span></span> },
              ]}
              emptyText={`Nobody won a Lucky Box reward in ${monthLabel(month)}.`}
            />
          </AsyncView>
        </div>
      ) : (
        <div className="card__body" style={{ paddingTop: 0 }}>
          <div className="hstack" style={{ marginBottom: 8, alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <b style={{ fontSize: 13.5 }}>{monthLabel(month)}</b>
            {person && (
              <span className="muted" style={{ fontSize: 12.5 }}>
                Showing only {person.user} (ID {person.displayId}). <button type="button" className="link" onClick={() => setPerson(null)}>Show everyone</button>
              </span>
            )}
            <div className="grow" />
            <ExportButtons show={canExport} disabled={!(rewards.data || []).length} label="Export" onExport={exportWins} />
          </div>
          <AsyncView loading={rewards.loading} error={rewards.error} reload={rewards.reload}>
            <DataTable
              rows={rewards.data || []}
              pageSize={25}
              searchKeys={['user', 'username', 'displayId', 'date']}
              searchPlaceholder="Search by name, username, User ID or date…"
              columns={[
                personCol('user', 'username'),
                { key: 'displayId', header: 'User ID', render: (r) => <span className="mono muted">{r.displayId}</span> },
                { key: 'date', header: 'Date', sortable: true, render: (r) => r.date },
                { key: 'time', header: 'Time (IST)', render: (r) => <span className="mono">{r.time}</span> },
                numCol('diamonds', 'Diamonds'),
                { key: 'streamIdShort', header: 'Live', render: (r) => <span className="mono muted">{r.streamIdShort}</span> },
                { key: 'pulledBack', header: 'Status', render: (r) => (r.pulledBack ? <StatusBadge value="Pulled back" /> : <span className="muted">Paid</span>) },
              ]}
              rowActions={(r) => (r.pulledBack ? [] : [{ label: 'Pull back', icon: 'refresh', onClick: () => setPulling(r) }])}
              emptyText={`No Lucky Box rewards in ${monthLabel(month)}${person ? ` for ${person.user}` : ''}.`}
            />
          </AsyncView>
        </div>
      )}

      {pulling && (
        <ConfirmDialog
          title={`Pull back ${num(pulling.diamonds)} diamonds from ${pulling.user}?`}
          danger
          busy={busy}
          confirmLabel="Pull back"
          message="The diamonds are taken out of the host's wallet again and the host is told. It only works while they still have them, and it can be done once per win. The same live is not paid a second time."
          onConfirm={pullBack}
          onClose={() => setPulling(null)}
        />
      )}
    </Card>
  )
}
