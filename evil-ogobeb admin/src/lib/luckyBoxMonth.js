/* Lucky Box rewards month by month, in INDIA time (IST, UTC+5:30, no daylight saving): the month list, how a moment is written (date and time), and the rows and totals of the
   page's "Rewards by month" card. Plain functions, tested in luckyBoxMonth.test.js. The numbers themselves come from the database (sabalive migration 20261124120000:
   lucky_box_month_people / lucky_box_month_rewards); nothing is added up from the wrong place here. */
const IST_OFFSET_MS = 5.5 * 3600 * 1000
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export const NEEDS_DB_UPDATE = '20261124120000_lucky_box_by_month'

/* "YYYY-MM" -> "November 2026" */
export const monthLabel = (value) => {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(value || ''))
  return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : String(value || '')
}

/* The current India month and the `count - 1` before it, newest first, as select options. `now` may be any moment in any time zone. */
export function monthOptions(now = new Date(), count = 12) {
  const ist = new Date(now.getTime() + IST_OFFSET_MS)
  let y = ist.getUTCFullYear()
  let m = ist.getUTCMonth()
  const out = []
  for (let i = 0; i < count; i += 1) {
    const value = `${y}-${String(m + 1).padStart(2, '0')}`
    out.push({ value, label: monthLabel(value) })
    m -= 1
    if (m < 0) { m = 11; y -= 1 }
  }
  return out
}

const DATE = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })
const TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true })

/* A moment in India time: { date: '31 Oct 2026', time: '11:59 PM' } (empty strings for a missing or unreadable value) */
export function istParts(iso) {
  const t = new Date(iso)
  if (!iso || Number.isNaN(t.getTime())) return { date: '', time: '' }
  return { date: DATE.format(t), time: TIME.format(t).replace(/ /g, ' ') }
}

const shortId = (uuid) => (uuid ? String(uuid).slice(0, 8) : '')

/* one person of the month (lucky_box_month_people) */
export function mapPerson(r) {
  const won = Number(r.diamonds)
  const pulled = Number(r.pulled_back_diamonds || 0)
  return {
    id: r.profile_id,
    user: r.name || '—',
    username: r.username,
    displayId: r.display_id,
    wins: Number(r.wins),
    won,
    pulled,
    net: won - pulled,
    firstAt: r.first_win,
    lastAt: r.last_win,
    first: istParts(r.first_win),
    last: istParts(r.last_win),
  }
}

/* one win of the month (lucky_box_month_rewards); `id` is the ledger row the Pull back call needs */
export function mapReward(r) {
  const at = istParts(r.won_at)
  return {
    id: r.reward_id,
    user: r.name || '—',
    username: r.username,
    displayId: r.display_id,
    diamonds: Number(r.diamonds),
    wonAt: r.won_at,
    date: at.date,
    time: at.time,
    streamId: r.stream_id,
    streamIdShort: shortId(r.stream_id),
    pulledBack: !!r.pulled_back,
  }
}

/* the tiles above the month's tables, from the people rows */
export function monthTotals(people) {
  const list = people || []
  const won = list.reduce((s, p) => s + p.won, 0)
  const pulled = list.reduce((s, p) => s + p.pulled, 0)
  return { people: list.length, wins: list.reduce((s, p) => s + p.wins, 0), won, pulled, net: won - pulled }
}

/* Excel / CSV columns (the date and the time are two columns, in India time) */
export const PEOPLE_COLUMNS = [
  { header: 'User ID', value: (r) => r.displayId },
  { header: 'Name', value: (r) => r.user },
  { header: 'Wins', value: (r) => r.wins, type: 'int' },
  { header: 'Diamonds won', value: (r) => r.won, type: 'int' },
  { header: 'Pulled back', value: (r) => r.pulled, type: 'int' },
  { header: 'Net kept', value: (r) => r.net, type: 'int' },
  { header: 'First win (IST)', value: (r) => `${r.first.date} ${r.first.time}`.trim() },
  { header: 'Last win (IST)', value: (r) => `${r.last.date} ${r.last.time}`.trim() },
]
export const REWARD_COLUMNS = [
  { header: 'User ID', value: (r) => r.displayId },
  { header: 'Name', value: (r) => r.user },
  { header: 'Date', value: (r) => r.date },
  { header: 'Time (IST)', value: (r) => r.time },
  { header: 'Diamonds', value: (r) => r.diamonds, type: 'int' },
  { header: 'Status', value: (r) => (r.pulledBack ? 'Pulled back' : 'Paid') },
]
