import test from 'node:test'
import assert from 'node:assert/strict'
import {
  checkLiveForm, featuredFirst, featuredList, reorderFeatured, rankLabel, sinceLabel, liveErrorText, mediaErrorText, MAX_TITLE,
  LIVE_KINDS, isLiveKind, modeLabel, isMissingFunctionError, peakLevel, columnNamedInError, watchingLabel, checkBoostSettings, isBoostSettingsMissing, MAX_BOOST_MINIMUM,
} from './staffLiveRules.js'

const L = (id, featuredRank, viewers = 0, startedAt = '2026-11-29T10:00:00Z') => ({ id, featuredRank, viewers, startedAt })

test('the form needs a host and a title of 1 to 80 characters', () => {
  assert.equal(checkLiveForm({ hostId: '', title: 'x' }), 'Choose the host account that goes live.')
  assert.equal(checkLiveForm({ hostId: 'h', title: '   ' }), 'Give the live a title.')
  assert.equal(checkLiveForm({ hostId: 'h', title: undefined }), 'Give the live a title.')
  assert.equal(checkLiveForm({ hostId: 'h', title: 'a'.repeat(MAX_TITLE + 1) }), `The title can be ${MAX_TITLE} characters at most.`)
  assert.equal(checkLiveForm({ hostId: 'h', title: ' Welcome ' }), null)
  assert.equal(checkLiveForm({ hostId: 'h', title: 'a'.repeat(MAX_TITLE) }), null)
})

test('the list order: featured by rank first, then by viewers, then the newest', () => {
  const rows = [L('a', null, 50), L('b', 2, 1), L('c', null, 500), L('d', 1, 0), L('e', null, 50, '2026-11-29T11:00:00Z')]
  assert.deepEqual(featuredFirst(rows).map((r) => r.id), ['d', 'b', 'c', 'e', 'a'])
  assert.deepEqual(rows.map((r) => r.id), ['a', 'b', 'c', 'd', 'e'], 'the input is not changed')
  assert.deepEqual(featuredList(rows).map((r) => r.id), ['d', 'b'])
})

test('two lives with the same rank keep the app\'s tie-break (more viewers first)', () => {
  assert.deepEqual(featuredFirst([L('a', 1, 3), L('b', 1, 9)]).map((r) => r.id), ['b', 'a'])
})

test('reorderFeatured renumbers 1, 2, 3 and only reports the lives that change', () => {
  const rows = [L('a', 1), L('b', 2), L('c', 3), L('x', null), L('y', null)]
  assert.deepEqual(reorderFeatured(rows, 'x', 'top'), [{ id: 'x', rank: 1 }, { id: 'a', rank: 2 }, { id: 'b', rank: 3 }, { id: 'c', rank: 4 }])
  assert.deepEqual(reorderFeatured(rows, 'x', 'end'), [{ id: 'x', rank: 4 }])
  assert.deepEqual(reorderFeatured(rows, 'c', 'up'), [{ id: 'c', rank: 2 }, { id: 'b', rank: 3 }])
  assert.deepEqual(reorderFeatured(rows, 'a', 'down'), [{ id: 'b', rank: 1 }, { id: 'a', rank: 2 }])
  assert.deepEqual(reorderFeatured(rows, 'a', 'up'), [], 'already first: nothing to change')
  assert.deepEqual(reorderFeatured(rows, 'c', 'down'), [], 'already last: nothing to change')
  assert.deepEqual(reorderFeatured(rows, 'b', 'remove'), [{ id: 'c', rank: 2 }, { id: 'b', rank: null }])
  assert.deepEqual(reorderFeatured(rows, 'y', 'remove'), [], 'not featured: nothing to take off')
  assert.deepEqual(reorderFeatured(rows, 'x', 'sideways'), [])
  assert.deepEqual(reorderFeatured(rows, 'x', 'up'), [], 'a live that is not featured cannot move up')
})

test('a gap or a tie in the stored ranks is cleaned up by the next change', () => {
  const rows = [L('a', 5), L('b', 5, 10), L('c', 9)]
  // order now: b (tie, more viewers), a, c -> promoting c to the top renumbers all of them
  assert.deepEqual(reorderFeatured(rows, 'c', 'top'), [{ id: 'c', rank: 1 }, { id: 'b', rank: 2 }, { id: 'a', rank: 3 }])
})

test('labels', () => {
  assert.equal(rankLabel(1), 'Featured · #1')
  assert.equal(rankLabel(null), '')
  assert.equal(rankLabel(undefined), '')
  const now = Date.parse('2026-11-29T12:00:00Z')
  assert.equal(sinceLabel('2026-11-29T11:59:30Z', now), '30 s')
  assert.equal(sinceLabel('2026-11-29T11:53:00Z', now), '7 min')
  assert.equal(sinceLabel('2026-11-29T10:55:00Z', now), '1 h 05 min')
  assert.equal(sinceLabel('nonsense', now), '—')
  assert.equal(sinceLabel('2026-11-29T12:00:10Z', now), '0 s', 'a clock a little ahead never goes negative')
})

test('errors become sentences, the missing-update cases say what is missing', () => {
  assert.match(liveErrorText({ message: 'Could not find the function public.admin_start_live(p_host, p_title) in the schema cache' }), /20261129100000/)
  assert.match(liveErrorText({ message: 'relation "public.staff_live_sessions" does not exist' }), /20261129100000/)
  assert.match(liveErrorText({ message: 'staff-live-token: Requested function was not found' }), /not deployed/)
  assert.equal(liveErrorText({ message: 'This account is already live' }), 'This account is already live')
  assert.equal(liveErrorText(null), 'Something went wrong.')
  assert.match(mediaErrorText({ name: 'NotAllowedError' }), /Allow them/)
  assert.match(mediaErrorText({ name: 'NotFoundError' }), /No camera/)
  assert.match(mediaErrorText({ name: 'NotReadableError' }), /another program/)
  assert.equal(mediaErrorText({ message: 'odd' }), 'odd')
})

test('the two live kinds the panel offers: video and audio', () => {
  assert.deepEqual(LIVE_KINDS.map((k) => k.value), ['video', 'audio'])
  assert.deepEqual(LIVE_KINDS.map((k) => k.label), ['Video live', 'Audio live'])
  assert.equal(isLiveKind('video'), true)
  assert.equal(isLiveKind('audio'), true)
  for (const bad of ['pk', '', 'Video', null, undefined, 7]) assert.equal(isLiveKind(bad), false)
})

test('the form checks the live kind only when one is given, and before the other fields', () => {
  assert.equal(checkLiveForm({ hostId: 'h', title: 'x', kind: 'audio' }), null)
  assert.equal(checkLiveForm({ hostId: 'h', title: 'x', kind: 'video' }), null)
  assert.equal(checkLiveForm({ hostId: 'h', title: 'x' }), null, 'no kind given: unchanged from before')
  assert.equal(checkLiveForm({ hostId: 'h', title: 'x', kind: 'pk' }), 'Choose a video live or an audio live.')
  assert.equal(checkLiveForm({ hostId: '', title: '', kind: 'audio' }), 'Choose the host account that goes live.')
})

test('the Type column names the mode', () => {
  assert.equal(modeLabel('audio'), 'Audio')
  assert.equal(modeLabel('video'), 'Video')
  assert.equal(modeLabel('pk'), 'PK')
  assert.equal(modeLabel(undefined), 'Video')
})

test('a missing audio start function says which update is missing; other refusals are shown as they are', () => {
  const missing = { code: 'PGRST202', message: 'Could not find the function public.admin_start_live_v2(p_host, p_mode, p_title) in the schema cache' }
  assert.match(liveErrorText(missing), /20261130100000/)
  assert.match(liveErrorText(missing), /video live can still be started/)
  assert.doesNotMatch(liveErrorText(missing), /20261129100000/, 'not the first update\'s message')
  assert.equal(liveErrorText({ message: 'This account is already live' }), 'This account is already live')
  assert.equal(liveErrorText({ message: 'Choose a video live or an audio live' }), 'Choose a video live or an audio live')
  // the first version's message is unchanged
  assert.match(liveErrorText({ code: 'PGRST202', message: 'Could not find the function public.admin_start_live(p_host, p_title) in the schema cache' }), /20261129100000/)
})

test('only "the function does not exist" lets a video live fall back to the first version', () => {
  assert.equal(isMissingFunctionError({ code: 'PGRST202', message: 'x' }), true)
  assert.equal(isMissingFunctionError({ message: 'Could not find the function public.admin_start_live_v2 in the schema cache' }), true)
  assert.equal(isMissingFunctionError({ message: 'This account is already live' }), false)
  assert.equal(isMissingFunctionError({ code: '42501', message: 'permission denied for function admin_start_live_v2' }), false)
  assert.equal(isMissingFunctionError({ message: 'Only a Master or Super Admin can start a live from the panel' }), false)
  assert.equal(isMissingFunctionError(null), false)
})

test('the microphone level: silence is 0, speech moves it, a loud sound fills the bar', () => {
  assert.equal(peakLevel(new Uint8Array(512).fill(128)), 0)
  assert.equal(peakLevel(new Uint8Array(0)), 0)
  assert.equal(peakLevel(undefined), 0)
  const speech = new Uint8Array(512).fill(128); speech[10] = 128 + 32; speech[11] = 128 - 8
  assert.equal(peakLevel(speech), 0.5)
  const loud = new Uint8Array(512).fill(128); loud[3] = 255
  assert.equal(peakLevel(loud), 1)
  const full = new Uint8Array(512).fill(128); full[3] = 128 + 64
  assert.equal(peakLevel(full), 1, 'half of the range is already a full bar')
  const quietNegative = new Uint8Array(512).fill(128); quietNegative[0] = 112
  assert.equal(peakLevel(quietNegative), 0.25, 'a dip below silence counts as much as a peak above it')
})

test('a database that lacks a column names it, and the page asks again without that column', () => {
  const cols = ['featured_rank', 'featured_boost']
  assert.equal(columnNamedInError(cols, 'column live_streams.featured_boost does not exist'), 'featured_boost')
  assert.equal(columnNamedInError(cols, 'column live_streams.featured_rank does not exist'), 'featured_rank')
  assert.equal(columnNamedInError(cols, 'Could not find the \'featured_boost\' column of \'live_streams\' in the schema cache'), 'featured_boost')
  assert.equal(columnNamedInError(cols, 'permission denied for table live_streams'), null, 'any other error is not swallowed')
  assert.equal(columnNamedInError([], 'column live_streams.featured_boost does not exist'), null)
  assert.equal(columnNamedInError(cols, undefined), null)
})

test('the Watching cell: the real audience, and what the apps show for a lifted featured live', () => {
  assert.equal(watchingLabel({ viewers: 3, boost: 8 }), '3 (apps show 11)')
  assert.equal(watchingLabel({ viewers: 10, boost: 0 }), '10')
  assert.equal(watchingLabel({ viewers: 0, boost: 14 }), '0 (apps show 14)')
  assert.equal(watchingLabel({}), '0')
  assert.equal(watchingLabel({ viewers: -2, boost: -1 }), '0', 'never negative')
})

test('the minimum shown for a featured live: a whole number from 0 to 1000', () => {
  assert.equal(MAX_BOOST_MINIMUM, 1000)
  for (const ok of ['0', '200', ' 200 ', '1000', 0, 200]) assert.equal(checkBoostSettings(ok), null, String(ok))
  for (const bad of ['', '  ', '-1', '12.5', 'abc', '2e2', '1001', null, undefined]) assert.notEqual(checkBoostSettings(bad), null, String(bad))
  assert.match(checkBoostSettings('1001'), /1000 at most/)
  assert.match(checkBoostSettings('x'), /whole number from 0 to 1000/)
})

test('a project without the settings table is recognised, other errors are not', () => {
  assert.equal(isBoostSettingsMissing({ code: 'PGRST205', message: 'x' }), true)
  assert.equal(isBoostSettingsMissing({ message: "Could not find the table 'public.featured_boost_settings' in the schema cache" }), true)
  assert.equal(isBoostSettingsMissing({ message: 'relation "featured_boost_settings" does not exist' }), true)
  assert.equal(isBoostSettingsMissing({ message: 'permission denied for table featured_boost_settings' }), false)
  assert.equal(isBoostSettingsMissing(null), false)
})

test('saving the setting on a project without the update says which update is missing', () => {
  const missing = { code: 'PGRST202', message: 'Could not find the function public.admin_set_featured_boost(p_enabled, p_minimum) in the schema cache' }
  assert.match(liveErrorText(missing), /20261130110000/)
  assert.equal(liveErrorText({ message: 'The minimum is a number from 0 to 1000' }), 'The minimum is a number from 0 to 1000')
})
