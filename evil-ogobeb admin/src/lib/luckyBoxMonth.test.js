import test from 'node:test'
import assert from 'node:assert/strict'
import { monthLabel, monthOptions, istParts, mapPerson, mapReward, monthTotals, PEOPLE_COLUMNS, REWARD_COLUMNS } from './luckyBoxMonth.js'

test('a month value reads as a month and year', () => {
  assert.equal(monthLabel('2026-11'), 'November 2026')
  assert.equal(monthLabel('2027-01'), 'January 2027')
  assert.equal(monthLabel('nonsense'), 'nonsense')
})

test('the month list starts at the current INDIA month, newest first, across a year end', () => {
  // 21:31 UTC on 31 Oct is already 03:01 on 1 Nov in India: the list starts at November
  const a = monthOptions(new Date('2026-10-31T21:31:00Z'), 3)
  assert.deepEqual(a.map((o) => o.value), ['2026-11', '2026-10', '2026-09'])
  assert.equal(a[0].label, 'November 2026')
  // one minute before India midnight it is still October
  assert.equal(monthOptions(new Date('2026-10-31T18:29:00Z'), 1)[0].value, '2026-10')
  // back across the year end
  assert.deepEqual(monthOptions(new Date('2027-01-15T10:00:00Z'), 3).map((o) => o.value), ['2027-01', '2026-12', '2026-11'])
  assert.equal(monthOptions(new Date('2026-11-24T10:00:00Z')).length, 12)
})

test('a moment is written in India time, date and time apart', () => {
  // 18:29 UTC on 31 Oct = 23:59 IST the same day; 18:30 UTC = 00:00 IST on 1 Nov
  assert.deepEqual(istParts('2026-10-31T18:29:00Z'), { date: '31 Oct 2026', time: '11:59 PM' })
  assert.deepEqual(istParts('2026-10-31T18:30:00Z'), { date: '01 Nov 2026', time: '12:00 AM' })
  assert.deepEqual(istParts('2026-10-20T12:00:00Z'), { date: '20 Oct 2026', time: '5:30 PM' })
  assert.deepEqual(istParts(null), { date: '', time: '' })
  assert.deepEqual(istParts('not a date'), { date: '', time: '' })
})

test('a person row keeps what was won, what was pulled back and what is kept', () => {
  const p = mapPerson({ profile_id: 'p1', name: 'Asha', username: 'asha', display_id: 100260, wins: 2, diamonds: '6000', pulled_back_diamonds: '3000', first_win: '2026-10-05T10:00:00Z', last_win: '2026-10-31T18:29:00Z' })
  assert.deepEqual([p.wins, p.won, p.pulled, p.net], [2, 6000, 3000, 3000])
  assert.equal(p.first.time, '3:30 PM')
  assert.equal(p.last.date, '31 Oct 2026')
  assert.equal(mapPerson({ profile_id: 'p2', wins: 1, diamonds: 3000 }).user, '—')
})

test('a win row has the date and time apart and says whether it was pulled back', () => {
  const r = mapReward({ reward_id: 'd0000000-0000-0000-0000-000000000005', name: 'H2', display_id: 100261, diamonds: 2000, won_at: '2026-10-20T12:00:00Z', stream_id: 'abcdef12-0000-0000-0000-000000000000', pulled_back: true })
  assert.deepEqual([r.date, r.time, r.diamonds, r.pulledBack, r.streamIdShort], ['20 Oct 2026', '5:30 PM', 2000, true, 'abcdef12'])
  assert.equal(mapReward({ reward_id: 'x', won_at: '2026-10-20T12:00:00Z', diamonds: 1 }).pulledBack, false)
})

test('the totals add up the people of the month', () => {
  const people = [
    mapPerson({ profile_id: 'a', wins: 2, diamonds: 6000, pulled_back_diamonds: 0 }),
    mapPerson({ profile_id: 'b', wins: 2, diamonds: 4000, pulled_back_diamonds: 2000 }),
  ]
  assert.deepEqual(monthTotals(people), { people: 2, wins: 4, won: 10000, pulled: 2000, net: 8000 })
  assert.deepEqual(monthTotals([]), { people: 0, wins: 0, won: 0, pulled: 0, net: 0 })
  assert.deepEqual(monthTotals(null), { people: 0, wins: 0, won: 0, pulled: 0, net: 0 })
})

test('the export columns carry the app User ID, the date and the time in India time', () => {
  const r = mapReward({ reward_id: 'x', name: 'H1', display_id: 100260, diamonds: 3000, won_at: '2026-10-31T18:29:00Z', pulled_back: false })
  assert.deepEqual(REWARD_COLUMNS.map((c) => c.header), ['User ID', 'Name', 'Date', 'Time (IST)', 'Diamonds', 'Status'])
  assert.deepEqual(REWARD_COLUMNS.map((c) => c.value(r)), [100260, 'H1', '31 Oct 2026', '11:59 PM', 3000, 'Paid'])
  const p = mapPerson({ profile_id: 'a', name: 'H1', display_id: 100260, wins: 1, diamonds: 3000, pulled_back_diamonds: 0, first_win: '2026-10-31T18:29:00Z', last_win: '2026-10-31T18:29:00Z' })
  assert.equal(PEOPLE_COLUMNS.find((c) => c.header === 'First win (IST)').value(p), '31 Oct 2026 11:59 PM')
})
