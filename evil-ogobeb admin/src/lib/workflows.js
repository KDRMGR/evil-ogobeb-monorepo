import { supabase } from './supabase.js'
import { missesColumn } from './panelRules.js'
import { shortId, fmtDate } from './admin.js'
import { isMissingFunction } from './dbErrors.js'

const unwrap = ({ data, error }) => { if (error) throw error; return data }
const titleCase = (s) => (s ? String(s).split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : s)
const myId = async () => (await supabase.auth.getSession()).data.session?.user?.id

/* ------------------------------------------------------------ pickers
   Every option carries `search` (lower-case name, username and app User ID) so a type-to-search picker finds a person by the User ID they see in the app. */
const personOption = (value, p, extra = {}) => ({
  value,
  label: `${p?.name || shortId(value)}${p?.username ? ` (@${p.username})` : ''}${p?.display_id != null ? ` · ID ${p.display_id}` : ''}`,
  search: `${p?.name || ''} ${p?.username || ''} ${p?.display_id ?? ''} ${extra.searchMore || ''}`.toLowerCase(),
  ...extra.fields,
})
export async function agencyOptions() {
  const rows = unwrap(await supabase.from('agencies').select('id, name, display_id').order('name'))
  return rows.map((a) => ({
    value: a.id,
    label: `${a.name}${a.display_id != null ? ` · Agency ID ${a.display_id}` : ''}`,
    search: `${a.name} ${a.display_id ?? ''}`.toLowerCase(),
  }))
}
export async function hostOptions() {
  const rows = unwrap(await supabase.from('host_profiles').select('profile_id, agency_id, profiles(name, username, display_id)'))
  return rows.map((h) => personOption(h.profile_id, h.profiles, { fields: { agency_id: h.agency_id } }))
}
export async function subAdminOptions() {
  const rows = unwrap(await supabase.from('staff_roles').select('user_id, agency_id, profiles!user_id(name, username, display_id)').eq('role', 'sub_admin'))
  return rows.map((s) => personOption(s.user_id, s.profiles, { fields: { agency_id: s.agency_id } }))
}

/* ------------------------------------------------------------ transfer requests */
export async function listTransferRequests() {
  const rows = unwrap(await supabase
    .from('transfer_requests')
    .select('id, subject_type, subject_id, status, reason, created_at, decided_at, subject:subject_id(name, username, display_id), from_agency:from_agency_id(name), to_agency:to_agency_id(name), requester:requested_by(name, display_id)')
    .order('created_at', { ascending: false })
    .limit(500))
  return rows.map((r) => ({
    id: r.id,
    idShort: shortId(r.id),
    type: titleCase(r.subject_type),
    subject: r.subject?.name || shortId(r.subject_id),
    // the app User ID of the person moved (and of whoever asked), so the lists can be searched by it
    subjectId: r.subject?.display_id == null ? '' : String(r.subject.display_id),
    requestedById: r.requester?.display_id == null ? '' : String(r.requester.display_id),
    from: r.from_agency?.name || '—',
    to: r.to_agency?.name || '—',
    requestedBy: r.requester?.name || '—',
    reason: r.reason || '—',
    status: titleCase(r.status),
    date: fmtDate(r.created_at),
  }))
}

export async function createTransferRequest({ subject_type, subject_id, from_agency_id, to_agency_id, reason }) {
  const requested_by = await myId()
  return unwrap(await supabase.from('transfer_requests').insert({
    subject_type, subject_id,
    from_agency_id: from_agency_id || null,
    to_agency_id, requested_by, reason: reason || null,
  }).select().single())
}

export async function decideTransfer(id, approve) {
  return unwrap(await supabase.rpc('decide_transfer_request', { p_request_id: id, p_approve: approve }))
}

/* ------------------------------------------------------------ host applications */
export async function listHostApplications() {
  const rows = unwrap(await supabase
    .from('host_applications')
    .select('id, experience, followers_other_apps, status, created_at, reviewed_at, applicant:applicant_id(name, username), agencies(name)')
    .order('created_at', { ascending: false })
    .limit(500))
  return rows.map((r) => ({
    id: r.id,
    idShort: shortId(r.id),
    applicant: r.applicant?.name || '—',
    username: r.applicant?.username,
    agency: r.agencies?.name || 'Direct (no agency)',
    experience: r.experience || '—',
    extFollowers: r.followers_other_apps || 0,
    status: titleCase(r.status),
    submitted: fmtDate(r.created_at),
  }))
}

export async function markHostApplicationUnderReview(id) {
  const reviewed_by = await myId()
  return unwrap(await supabase.from('host_applications')
    .update({ status: 'under_review', reviewed_by, reviewed_at: new Date().toISOString() })
    .eq('id', id).select().single())
}

// Approve/reject goes through the RPC: approving also creates the
// host_profiles row and flips profiles.is_host.
export async function decideHostApplication(id, approve) {
  return unwrap(await supabase.rpc('decide_host_application', { p_application_id: id, p_approve: approve }))
}

/* ------------------------------------------------------------ assignments */
export async function listAssignments() {
  const rows = unwrap(await supabase
    .from('assignments')
    .select('id, shift, target_hours, done_hours, status, created_at, host:host_id(name), sub_admin:sub_admin_id(name)')
    .order('created_at', { ascending: false })
    .limit(500))
  return rows.map((r) => ({
    id: r.id,
    idShort: shortId(r.id),
    host: r.host?.name || '—',
    subAdmin: r.sub_admin?.name || '—',
    shift: titleCase(r.shift),
    target: Number(r.target_hours) || 0,
    done: Number(r.done_hours) || 0,
    status: titleCase(r.status),
  }))
}

export async function createAssignment({ host_id, sub_admin_id, shift, target_hours }) {
  return unwrap(await supabase.from('assignments').insert({
    host_id, sub_admin_id,
    shift: (shift || 'flexible').toLowerCase(),
    target_hours: Number(target_hours) || 0,
  }).select().single())
}

export async function updateAssignment(id, patch) {
  const clean = { ...patch }
  if (clean.shift) clean.shift = clean.shift.toLowerCase()
  if (clean.status) clean.status = clean.status.toLowerCase()
  for (const k of ['target_hours', 'done_hours']) if (clean[k] != null && clean[k] !== '') clean[k] = Number(clean[k])
  return unwrap(await supabase.from('assignments').update(clean).eq('id', id).select().single())
}

/* Remove an assignment. Row-level security answers "0 rows" for one you may not delete, so check it. */
export async function deleteAssignment(id) {
  const { data, error } = await supabase.from('assignments').delete().eq('id', id).select('id')
  if (error) throw error
  if (!data || !data.length) throw new Error('That assignment could not be removed')
}

/* ------------------------------------------------------------ withdrawals */
export async function listWithdrawals() {
  const rows = unwrap(await supabase
    .from('withdrawals')
    .select('id, diamonds, amount_inr, status, requested_at, processed_at, payee:profile_id(name, username)')
    .order('requested_at', { ascending: false })
    .limit(500))
  return rows.map((r) => ({
    id: r.id,
    idShort: shortId(r.id),
    payee: r.payee?.name || '—',
    username: r.payee?.username,
    diamonds: r.diamonds || 0,
    amountInr: r.amount_inr,
    status: titleCase(r.status),
    requested: fmtDate(r.requested_at),
    processed: r.processed_at ? fmtDate(r.processed_at) : '—',
  }))
}

export async function decideWithdrawal(id, approve) {
  return unwrap(await supabase.rpc('decide_withdrawal', { p_withdrawal_id: id, p_approve: approve }))
}

/* ------------------------------------------------------------ live requests */
export async function listLiveRequests() {
  const rows = unwrap(await supabase
    .from('live_requests')
    .select('id, type, priority, status, notes, created_at, reviewed_at, agency_id, agency:agency_id(name, display_id), host:host_id(name, username, display_id, host_profiles(agency_id, agencies(name, display_id))), reviewer:reviewed_by(name)')
    .order('created_at', { ascending: false })
    .limit(500))
  return rows.map((r) => ({
    id: r.id,
    idShort: shortId(r.id),
    host: r.host?.name || '—',
    username: r.host?.username,
    userDisplayId: r.host?.display_id,
    // a first-time applicant has no host_profiles row yet, so the agency comes
    // from the request itself (live_requests.agency_id); older rows fall back to the host's agency
    agency: r.agency?.name || r.host?.host_profiles?.agencies?.name || '—',
    agencyDisplayId: r.agency?.display_id ?? r.host?.host_profiles?.agencies?.display_id ?? null,
    agencyId: r.agency_id || r.host?.host_profiles?.agency_id || null,
    type: titleCase(r.type),
    priority: titleCase(r.priority),
    notes: r.notes || '—',
    status: titleCase(r.status),
    // reviewed_at with no reviewer means the system decided it (e.g. the
    // go-live lockdown auto-rejecting), not that the "by" data is missing.
    reviewedBy: r.reviewer?.name || (r.reviewed_at ? 'Auto-rejected' : '—'),
    submitted: fmtDate(r.created_at),
    reviewed: r.reviewed_at ? fmtDate(r.reviewed_at) : '—',
  }))
}

/* Goes through decide_live_request (not a bare UPDATE): approving a go-live
   request must also make the applicant a host of that agency. It re-checks
   server-side that the caller manages the request's agency. */
export async function decideLiveRequest(id, approve) {
  return unwrap(await supabase.rpc('decide_live_request', { p_id: id, p_approve: approve }))
}

/* ------------------------------------------------------------ KYC verifications */
export async function listKycReviews() {
  const rows = unwrap(await supabase
    .from('kyc_verifications')
    .select('id, document_type, document_url, status, created_at, reviewed_at, subject:profile_id(name, username), reviewer:reviewed_by(name)')
    .order('created_at', { ascending: false })
    .limit(500))
  return rows.map((r) => ({
    id: r.id,
    idShort: shortId(r.id),
    person: r.subject?.name || '—',
    username: r.subject?.username,
    docType: r.document_type ? titleCase(r.document_type) : '—',
    docUrl: r.document_url || '',
    status: titleCase(r.status),
    reviewedBy: r.reviewer?.name || '—',
    submitted: fmtDate(r.created_at),
    reviewed: r.reviewed_at ? fmtDate(r.reviewed_at) : '—',
  }))
}

export async function decideKyc(id, approve) {
  return unwrap(await supabase.rpc('decide_kyc', { p_verification_id: id, p_approve: approve }))
}

/* ------------------------------------------------------------ active live streams */
/* Kill stream (Live Monitor): ends somebody's live right now. `admin_end_stream` is gated by the same rule as Watch (monitor_lives) and writes an
   audit row. Resolves { ended: true } or { ended: false } (it was already over). */
export async function killStream(id) {
  const { data, error } = await supabase.rpc('admin_end_stream', { p_stream_id: id })
  if (error) {
    if (isMissingFunction(error)) throw new Error('Kill stream is not available on this project yet (its database update has not been applied).')
    throw error
  }
  return data
}

export async function listActiveStreams() {
  // rtc_provider (sabalive migration 20261106130000) says which server carries the live: 'agora' or 'livekit' (MS cloud). The Live Monitor needs it to join the right one.
  const read = (cols) => supabase
    .from('live_streams')
    .select(cols)
    .eq('status', 'live')
    .order('viewer_count', { ascending: false })
    .limit(200)
  const base = 'id, title, category, status, mode, is_pk, viewer_count, like_count, gift_coin_total, started_at, host:host_id(name, username, avatar_url)'
  // rtc_server (sabalive migration 20261205100000) says which MS cloud server carries the live; read it when the column exists, then without it, then without rtc_provider either
  let res = await read(`${base}, rtc_provider, rtc_server`)
  if (res.error && missesColumn(res.error, 'rtc_server')) res = await read(`${base}, rtc_provider`)
  if (res.error && missesColumn(res.error, 'rtc_provider')) res = await read(base)
  const rows = unwrap(res)
  return rows.map((s) => {
    const ms = s.started_at ? Date.now() - new Date(s.started_at).getTime() : 0
    const mins = Math.max(0, Math.floor(ms / 60000))
    return {
      id: s.id,
      idShort: shortId(s.id),
      host: s.host?.name || '—',
      username: s.host?.username,
      avatarUrl: s.host?.avatar_url,
      title: s.title || 'Untitled stream',
      category: s.category || '—',
      isPk: !!s.is_pk,
      isAudio: s.mode === 'audio',
      provider: s.rtc_provider === 'livekit' ? 'livekit' : 'agora',
      server: s.rtc_server === 'insanger' ? 'insanger' : 'livecore',
      viewers: s.viewer_count || 0,
      likes: s.like_count || 0,
      coins: s.gift_coin_total || 0,
      duration: mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`,
    }
  })
}
