/* Pure rules of the Master panel's "Go live" and "Featured lives" (sabalive migration 20261129100000). No browser, no database: tested in staffLiveRules.test.js.
   The app lists featured lives first, in the order typed here (1 = the very top), then the rest by viewers; featuredFirst() is the SAME order (lib/state/live_streams_controller.dart). */

export const MAX_TITLE = 80
export const MAX_RANK = 999

/* The two kinds of live the panel can start (sabalive migration 20261130100000): a video live (camera + microphone) or an audio live (an audio room: microphone only). */
export const LIVE_KINDS = [
  { value: 'video', label: 'Video live' },
  { value: 'audio', label: 'Audio live' },
]
export const isLiveKind = (k) => k === 'video' || k === 'audio'

/* The Type column of "Lives right now": the live's mode as a word. */
export const modeLabel = (mode) => (mode === 'audio' ? 'Audio' : mode === 'pk' ? 'PK' : 'Video')

/* null when the form can start a live, else the sentence to show. `kind` is only checked when it is given. */
export function checkLiveForm({ hostId, title, kind }) {
  if (kind !== undefined && !isLiveKind(kind)) return 'Choose a video live or an audio live.'
  if (!hostId) return 'Choose the host account that goes live.'
  const t = String(title || '').trim()
  if (!t) return 'Give the live a title.'
  if (t.length > MAX_TITLE) return `The title can be ${MAX_TITLE} characters at most.`
  return null
}

/* The order of the app's live list: featured first (rank 1, 2, 3 ...), then the rest. Within each group: the most watched first, then the newest. Does not change `rows`. */
export function featuredFirst(rows) {
  const rank = (r) => (Number.isInteger(r.featuredRank) ? r.featuredRank : Infinity)
  return [...rows].sort((a, b) => {
    const byRank = rank(a) === rank(b) ? 0 : rank(a) < rank(b) ? -1 : 1
    if (byRank) return byRank
    const byViews = (b.viewers || 0) - (a.viewers || 0)
    if (byViews) return byViews
    return String(b.startedAt || '').localeCompare(String(a.startedAt || ''))
  })
}

/* The featured lives in their order (a rank ties are broken the way the app breaks them). */
export function featuredList(rows) {
  return featuredFirst(rows).filter((r) => Number.isInteger(r.featuredRank))
}

/* What a change of the featured order does. `action`: 'top' (to rank 1), 'end' (after all the others), 'up', 'down', 'remove'. Returns the new ranks the database must be told, only
   for the lives whose rank changes: [{ id, rank }] with rank null = take it off the list. The featured lives are always renumbered 1, 2, 3 ... so the order stays clean. */
export function reorderFeatured(rows, id, action) {
  const current = featuredList(rows).map((r) => r.id)
  const was = new Map(rows.map((r) => [r.id, Number.isInteger(r.featuredRank) ? r.featuredRank : null]))
  let next = current.filter((x) => x !== id)
  const at = current.indexOf(id)
  if (action === 'top') next = [id, ...next]
  else if (action === 'end') next = [...next, id]
  else if (action === 'up' && at >= 0) next.splice(Math.max(at - 1, 0), 0, id)
  else if (action === 'down' && at >= 0) next.splice(Math.min(at + 1, next.length), 0, id)
  else if (action === 'remove') { /* the live is left out of `next` */ }
  else return []
  if (next.length > MAX_RANK) next = next.slice(0, MAX_RANK)
  const changes = []
  next.forEach((x, i) => { if (was.get(x) !== i + 1) changes.push({ id: x, rank: i + 1 }) })
  if (action === 'remove' && was.get(id) !== null && was.get(id) !== undefined) changes.push({ id, rank: null })
  return changes
}

/* "Featured · #1" or "" */
export const rankLabel = (rank) => (Number.isInteger(rank) ? `Featured · #${rank}` : '')

/* How long a live has been running: "42 s", "7 min", "1 h 05 min". */
export function sinceLabel(startedAt, nowMs = Date.now()) {
  const t = new Date(startedAt).getTime()
  if (!Number.isFinite(t)) return '—'
  const s = Math.max(0, Math.round((nowMs - t) / 1000))
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`
}

/* A database / function error as a sentence. The two "not installed yet" cases say which update is missing. */
export function liveErrorText(e) {
  const m = String(e?.message || e || '')
  if (/admin_set_featured_boost|featured_boost_settings/i.test(m) && /could not find|does not exist|schema cache|PGRST20\d/i.test(m)) {
    return 'This needs the database update 20261130110000 (featured lives in older apps), which has not been applied to this project yet.'
  }
  if (/admin_start_live_v2/i.test(m) && /could not find|does not exist|schema cache|PGRST20\d/i.test(m)) {
    return 'Audio lives need the database update 20261130100000 (Go Live: audio or video), which has not been applied to this project yet. A video live can still be started.'
  }
  if (/admin_start_live|admin_set_live_featured|admin_heartbeat_live|staff_live_publish_host|staff_live_sessions|featured_rank|schema cache|does not exist/i.test(m) && /could not find|does not exist|schema cache|PGRST20\d/i.test(m)) {
    return 'This needs the database update 20261129100000 (Go live and Featured lives), which has not been applied to this project yet.'
  }
  if (/staff-live-token/i.test(m) && /(not found|404|failed to send|FunctionsFetchError|Relay)/i.test(m)) {
    return 'The "staff-live-token" function is not deployed on this project yet.'
  }
  return m || 'Something went wrong.'
}

/* The camera and microphone: what the browser says when it refuses, as a sentence. */
export function mediaErrorText(e) {
  const name = e?.name || ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'The browser did not allow the camera or microphone. Allow them for this site (the lock icon in the address bar) and try again.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera or microphone was found on this device.'
  if (name === 'NotReadableError') return 'The camera or microphone is being used by another program. Close it and try again.'
  return e?.message || 'Could not start the camera and microphone.'
}

/* Did the database say that a function does not exist (an update that has not been applied to this project)? */
export function isMissingFunctionError(e) {
  return e?.code === 'PGRST202' || /could not find the function|not find the function|schema cache/i.test(String(e?.message || ''))
}

/* How loud the microphone is right now, 0 to 1: the biggest distance from silence in one block of 8-bit samples (128 = silence, as the browser's analyser gives them).
   Half of the full range reads as a full bar, so ordinary speech sits in the middle of the bar and a shout reaches the end. */
export function peakLevel(bytes) {
  let peak = 0
  for (let i = 0; i < (bytes?.length || 0); i += 1) peak = Math.max(peak, Math.abs(bytes[i] - 128))
  return Math.min(1, peak / 64)
}

/* The columns a project may not have yet: the first of `columns` that a database error names (so the page can ask again without it), or null. */
export function columnNamedInError(columns, message) {
  const m = String(message || '')
  return columns.find((c) => new RegExp(c, 'i').test(m)) || null
}

/* The "Watching" cell of a running live: the REAL audience, and - for a featured live that older apps are shown a lifted number for (sabalive migration 20261130110000) - what the apps show. */
export function watchingLabel({ viewers = 0, boost = 0 }) {
  const real = Math.max(Number(viewers) || 0, 0)
  const lift = Math.max(Number(boost) || 0, 0)
  return lift > 0 ? `${real} (apps show ${real + lift})` : String(real)
}

/* The minimum a featured live is shown as in older apps (sabalive migration 20261130110000): typed text -> null when it is fine, else the sentence to show. 0 to 1000, whole numbers. */
export const MAX_BOOST_MINIMUM = 1000
export function checkBoostSettings(minimumText) {
  const t = String(minimumText ?? '').trim()
  if (!/^\d+$/.test(t)) return `The minimum is a whole number from 0 to ${MAX_BOOST_MINIMUM}.`
  const n = Number(t)
  if (n > MAX_BOOST_MINIMUM) return `The minimum can be ${MAX_BOOST_MINIMUM} at most.`
  return null
}

/* Does this error say the settings table does not exist yet (the database update is missing)? */
export function isBoostSettingsMissing(e) {
  const m = String(e?.message || '')
  return e?.code === 'PGRST205' || (/featured_boost_settings/i.test(m) && /could not find|does not exist|schema cache/i.test(m))
}
