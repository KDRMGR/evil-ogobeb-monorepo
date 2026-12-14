import { supabase } from './supabase.js'
import { shortId, fmtDate, ROLE_LABEL } from './admin.js'
import { relativeTime } from './format.js'
import { notifyCoinsChanged } from './balance.js'
import { checkSpeed } from './effectFields.js'
import { fetchAllPages, profileOption, profileSearchFilter } from './profileSearch.js'
import { exactUserIdFrom } from './staffScope.js'
import { missesColumn } from './panelRules.js'
import { savingPicture } from './effectPicture.js'

const unwrap = ({ data, error }) => { if (error) throw error; return data }
const titleCase = (s) => (s ? String(s).split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : s)
const lc = (patch, keys) => { const o = { ...patch }; for (const k of keys) if (typeof o[k] === 'string') o[k] = o[k].toLowerCase(); return o }
const myId = async () => (await supabase.auth.getSession()).data.session?.user?.id
const num = (v) => (v === '' || v == null ? undefined : Number(v))

export const GIFT_CATEGORIES = ['basic', 'luxury', 'vehicle', 'special', 'event']
export const PLATFORMS = ['all', 'android', 'ios']

/* ---------------------------------------------------------------- pickers */
/* EVERYONE as picker entries, read in pages (the server returns at most 1000 rows per request, and a list that stopped at 1000 hid every person
   after the thousandth by name). Fine for lists that need the whole set; the coin-transfer pickers use searchProfileOptions instead. */
export async function profileOptions() {
  const rows = await fetchAllPages((from, to) => supabase.from('profiles')
    .select('id, name, username, display_id').order('name').order('id').range(from, to).then(unwrap))
  return rows.map(profileOption)
}

/* Find people as you type, by app User ID, name or username, 25 at a time (the profiles rules decide who is visible). Used by the coin-transfer
   pickers so a recipient is found however many people there are. */
export async function searchProfileOptions(text) {
  const filter = profileSearchFilter(text)
  if (!filter) return []
  const rows = unwrap(await supabase.from('profiles').select('id, name, username, display_id').or(filter).order('name').limit(25))
  // A Global / Country / Sub Admin / Agency account only lists the people in its chain (migration 20261102100000), but may still send coins to an
  // ordinary user whose exact app User ID it types: that one person is looked up on its own, never a list.
  const id = exactUserIdFrom(text)
  if (id != null && !rows.some((r) => Number(r.display_id) === id)) {
    const { data, error } = await supabase.rpc('find_user_for_coins', { p_display_id: id })
    if (!error && data?.length) rows.push(data[0])
  }
  return rows.map(profileOption)
}

/* ---------------------------------------------------------------- gifts */
export async function listGifts() {
  const columns = 'id, name, emoji, icon_url, price_coins, category, has_effect, status, sort_order, play_speed, sound_url'
  const read = (cols) => supabase.from('gifts').select(cols).order('sort_order').order('price_coins')
  let res = await read(`${columns}, picture_url`)
  if (res.error && missesColumn(res.error, 'picture_url')) res = await read(columns)
  return unwrap(res).map((g) => ({
    id: g.id, idShort: shortId(g.id),
    name: g.name, emoji: g.emoji, iconUrl: g.icon_url,
    pictureUrl: g.picture_url, // undefined on a database without the column
    playSpeed: g.play_speed == null ? null : Number(g.play_speed), soundUrl: g.sound_url,
    price: g.price_coins,
    category: titleCase(g.category),
    hasEffect: g.has_effect,
    status: titleCase(g.status),
  }))
}
export async function createGift(v) {
  const play_speed = checkSpeed(v.play_speed)
  return unwrap(await savingPicture({
    name: v.name, emoji: v.emoji || '🎁', icon_url: v.icon_url || null,
    play_speed, sound_url: v.sound_url || null,
    price_coins: num(v.price_coins),
    category: (v.category || 'basic').toLowerCase(),
    has_effect: !!v.has_effect,
    status: (v.status || 'active').toLowerCase(),
    ...(v.picture_url ? { picture_url: v.picture_url } : {}),
  }, (row) => supabase.from('gifts').insert(row).select().single()))
}
export async function updateGift(id, v) {
  const p = lc({ name: v.name, emoji: v.emoji, category: v.category, status: v.status }, ['category', 'status'])
  if (v.icon_url !== undefined) p.icon_url = v.icon_url || null
  if (v.play_speed !== undefined) p.play_speed = checkSpeed(v.play_speed)
  if (v.sound_url !== undefined) p.sound_url = v.sound_url || null
  if (v.price_coins != null) p.price_coins = num(v.price_coins)
  if (v.has_effect != null) p.has_effect = !!v.has_effect
  if (v.picture_url !== undefined) p.picture_url = v.picture_url || null
  return unwrap(await savingPicture(p, (patch) => supabase.from('gifts').update(patch).eq('id', id).select().single()))
}
export async function setGiftPicture(id, pictureUrl) {
  return unwrap(await supabase.from('gifts').update({ picture_url: pictureUrl }).eq('id', id).select('id').single())
}
export async function deleteGift(id) { const { error } = await supabase.from('gifts').delete().eq('id', id); if (error) throw error }

/* ---------------------------------------------------------------- coin packages */
export async function listCoinPackages() {
  const rows = unwrap(await supabase.from('coin_packages')
    .select('id, name, coins, bonus_coins, price_inr, platform, status, sort_order')
    .order('sort_order').order('price_inr'))
  return rows.map((p) => ({
    id: p.id, idShort: shortId(p.id),
    name: p.name, coins: p.coins, bonus: p.bonus_coins,
    price: p.price_inr,
    platform: titleCase(p.platform),
    status: titleCase(p.status),
  }))
}
export async function createCoinPackage(v) {
  return unwrap(await supabase.from('coin_packages').insert({
    name: v.name,
    coins: num(v.coins),
    bonus_coins: num(v.bonus_coins) || 0,
    price_inr: num(v.price_inr),
    platform: (v.platform || 'all').toLowerCase(),
    status: (v.status || 'active').toLowerCase(),
  }).select().single())
}
export async function updateCoinPackage(id, v) {
  const p = lc({ name: v.name, platform: v.platform, status: v.status }, ['platform', 'status'])
  for (const [k, col] of [['coins', 'coins'], ['bonus_coins', 'bonus_coins'], ['price_inr', 'price_inr']]) {
    if (v[k] != null && v[k] !== '') p[col] = Number(v[k])
  }
  return unwrap(await supabase.from('coin_packages').update(p).eq('id', id).select().single())
}
export async function deleteCoinPackage(id) { const { error } = await supabase.from('coin_packages').delete().eq('id', id); if (error) throw error }

/* ---------------------------------------------------------------- wallet ledger (Transactions) */
export async function listWalletLedger() {
  const rows = unwrap(await supabase.from('wallet_ledger')
    .select('id, kind, currency, amount, note, created_at, profiles(name, username)')
    .order('created_at', { ascending: false }).limit(500))
  return rows.map((r) => ({
    id: r.id, idShort: shortId(r.id),
    user: r.profiles?.name || '—',
    username: r.profiles?.username,
    kind: titleCase(r.kind),
    currency: titleCase(r.currency),
    amount: r.amount,
    note: r.note || '—',
    date: fmtDate(r.created_at),
    when: relativeTime(r.created_at),
  }))
}

/* ---------------------------------------------------------------- gift transactions (Gift History) */
export async function listGiftTransactions() {
  const rows = unwrap(await supabase.from('gift_transactions')
    .select('id, coins, created_at, sender:sender_id(name), receiver:receiver_id(name), gifts(name, emoji)')
    .order('created_at', { ascending: false }).limit(500))
  return rows.map((r) => ({
    id: r.id, idShort: shortId(r.id),
    sender: r.sender?.name || '—',
    receiver: r.receiver?.name || '—',
    gift: r.gifts ? `${r.gifts.emoji} ${r.gifts.name}` : '—',
    coins: r.coins,
    date: fmtDate(r.created_at),
    when: relativeTime(r.created_at),
  }))
}

/* ---------------------------------------------------------------- coin grants (Transfer Coins / History) */
export async function createCoinGrant({ granted_to, coins, note }) {
  const granted_by = await myId()
  return unwrap(await supabase.from('coin_grants').insert({
    granted_to, granted_by, coins: Number(coins), note: note || null,
  }).select().single())
}
const MY_TRANSFER_COLUMNS = 'id, coins, note, created_at, sender_id, sender:sender_id(name), recipient:recipient_id(name, username, staff_roles!user_id(role))'
/* The transfers this account sent or received. `pulled_back_at` (sabalive migration 20261106140000) is read when the column exists, so the page still loads before it. */
async function readMyTransfers(me) {
  const read = (cols) => supabase.from('coin_transfers').select(cols)
    .or(`sender_id.eq.${me},recipient_id.eq.${me}`)
    .order('created_at', { ascending: false }).limit(500)
  let res = await read(`${MY_TRANSFER_COLUMNS}, pulled_back_at`)
  if (res.error && missesColumn(res.error, 'pulled_back_at')) res = await read(MY_TRANSFER_COLUMNS)
  return unwrap(res)
}

/* Pull a wallet-to-wallet coin transfer back: the coins go from the recipient back to the sender, all or nothing, once. Needs the `pull_back_coins` permission
   (Master by default, anyone else when granted) and, unless Master / Super Admin, a transfer this account sent. A reason is required. */
export async function pullBackCoinTransfer(id, reason) {
  const { data, error } = await supabase.rpc('pull_back_coin_transfer', { p_transfer_id: id, p_reason: reason })
  if (error) throw error
  notifyCoinsChanged()
  return data
}

/* The signed-in Master's OWN coin history — grants and wallet transfers where
   this account is the sender/granter or the receiver, not the platform-wide
   list (RLS lets any admin read every row, so the filter lives here). */
export async function listMyCoinHistory() {
  const me = await myId()
  const typeOf = (p) => (p?.staff_roles?.role ? (ROLE_LABEL[p.staff_roles.role] || p.staff_roles.role) : 'User')
  const [grants, transfers] = await Promise.all([
    supabase.from('coin_grants')
      .select('id, coins, note, created_at, granted_by, recipient:granted_to(name, username, staff_roles!user_id(role)), granter:granted_by(name)')
      .or(`granted_by.eq.${me},granted_to.eq.${me}`)
      .order('created_at', { ascending: false }).limit(500).then(unwrap),
    readMyTransfers(me),
  ])
  const rows = [
    ...grants.map((r) => ({
      id: `grant-${r.id}`, grantId: r.id, idShort: shortId(r.id),
      recipient: r.recipient?.name || '—', username: r.recipient?.username, recipientType: typeOf(r.recipient),
      coins: r.coins, by: r.granter?.name || '—', note: r.note || '—',
      direction: r.granted_by === me ? 'Sent' : 'Received', canPullBack: r.granted_by === me,
      at: r.created_at, date: fmtDate(r.created_at),
    })),
    ...transfers.map((r) => ({
      id: `transfer-${r.id}`, idShort: shortId(r.id),
      recipient: r.recipient?.name || '—', username: r.recipient?.username, recipientType: typeOf(r.recipient),
      coins: Number(r.coins), by: r.sender?.name || '—', from: r.sender?.name || '—', note: r.note || '—',
      direction: r.sender_id === me ? 'Sent' : 'Received', canPullBack: false,
      transferId: r.id, senderId: r.sender_id, pulledBack: !!r.pulled_back_at,
      at: r.created_at, date: fmtDate(r.created_at),
    })),
  ]
  return rows.sort((a, b) => new Date(b.at) - new Date(a.at))
}

/* Reverses a coin_grants-sourced credit (a direct grant or one row of a
   distribute_coins batch) — deducts from the recipient's current balance,
   fails if they've already spent below what was granted. */
export async function pullBackCoinGrant(id) {
  const { error } = await supabase.rpc('pull_back_coin_grant', { p_grant_id: id })
  if (error) throw error
  notifyCoinsChanged()
}
