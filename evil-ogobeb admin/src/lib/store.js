import { supabase } from './supabase.js'
import { shortId } from './admin.js'
import { checkSpeed } from './effectFields.js'
import { parsePrice, missesColumn } from './panelRules.js'
import { savingPicture, lacksPicture } from './effectPicture.js'

const unwrap = ({ data, error }) => { if (error) throw error; return data }
const num = (v) => (v === '' || v == null ? undefined : Number(v))

/* The in-app Store (frames, Lucky ID, entry effects, garage vehicles, room
   skins) — store_items, see sabalive migrations 20260924100000 and
   20261002130000. The panel manages the catalog; the app reads it live. */
export const STORE_CATEGORIES = {
  frame: {
    label: 'Frames', singular: 'Frame', icon: 'frame',
    blurb: 'Frames sold in the Store → Frame tab, bought for a number of days. Frames users unlock by level or coins, or that you grant, are managed on the Profile Frame page. Either way the equipped frame shows on the user\'s profile and in every live.',
  },
  vip: {
    label: 'Lucky ID', singular: 'Lucky ID tier', icon: 'star',
    blurb: 'The tiers sold in the Store → Lucky ID tab. A purchase auto-equips and shows as a badge on the profile.',
  },
  entry_effect: {
    label: 'Entry Effects', singular: 'Entry effect', icon: 'userPlus',
    blurb: 'Played on screen for everyone in a live room when a user who equipped it walks in.',
  },
  vehicle: {
    label: 'Garage', singular: 'Vehicle', icon: 'briefcase',
    blurb: 'The vehicles in the Store → Garage tab. An equipped vehicle drives in on screen when its owner enters a live room.',
  },
  room_skin: {
    label: 'Room Skins', singular: 'Room skin', icon: 'layers',
    blurb: 'Background for a host\'s audio room. A host equips one in their Bag and every room they host uses it.',
  },
}
export const STORE_CATEGORY_KEYS = Object.keys(STORE_CATEGORIES)
export const STORE_STATUSES = ['active', 'inactive']

const row = (r) => ({
  id: r.id,
  idShort: shortId(r.id),
  category: r.category,
  name: r.name,
  emoji: r.emoji,
  assetUrl: r.asset_url,
  pictureUrl: r.picture_url, // undefined on a database without the column
  playSpeed: r.play_speed == null ? null : Number(r.play_speed),
  soundUrl: r.sound_url,
  price: r.price_coins,
  days: r.duration_days,
  status: r.status === 'active' ? 'Active' : 'Inactive',
  sort: r.sort_order,
  locked: !!r.locked,
})

const STORE_COLUMNS = 'id, category, name, emoji, asset_url, price_coins, duration_days, status, sort_order, play_speed, sound_url'

/* `locked` (sabalive migration 20261031100000) is read when the database has it; before that the page works as it did. */
export async function listStoreItems(category) {
  // items made from a VIP benefit's own picture (status 'vip_only', sabalive migration 20261114120000) are managed by their VIP product, not here
  const read = (cols) => supabase.from('store_items').select(cols).eq('category', category).neq('status', 'vip_only').order('sort_order').order('price_coins')
  let extra = ['locked', 'picture_url']
  let res = await read([STORE_COLUMNS, ...extra].join(', '))
  // either column may be missing on an older database: drop the one it names and read again
  while (res.error && extra.some((c) => missesColumn(res.error, c))) {
    extra = extra.filter((c) => !missesColumn(res.error, c))
    res = await read([STORE_COLUMNS, ...extra].join(', '))
  }
  return unwrap(res).map(row)
}

/* Entry effects / vehicles with an animation and no still picture, the hidden VIP ones included (they have no other place to get one). */
export async function listItemsLackingPictures(category) {
  const res = await supabase.from('store_items').select('id, name, asset_url, picture_url').eq('category', category).is('picture_url', null)
  if (res.error && missesColumn(res.error, 'picture_url')) return []
  return unwrap(res).filter((r) => lacksPicture(r.asset_url, r.picture_url)).map((r) => ({ id: r.id, name: r.name, url: r.asset_url }))
}

export async function setStorePicture(id, pictureUrl) {
  return unwrap(await supabase.from('store_items').update({ picture_url: pictureUrl }).eq('id', id).select('id').single())
}

/* A price of 0 (or an empty box) makes the item free, like a Lucky ID (migration 20261031100000). */
const validate = (v) => {
  if (!String(v.name || '').trim()) throw new Error('Name is required')
  parsePrice(v.price_coins)
  const days = num(v.duration_days)
  if (!(days > 0)) throw new Error('Duration must be at least 1 day')
}

export async function createStoreItem(category, v) {
  validate(v)
  const play_speed = checkSpeed(v.play_speed)
  return unwrap(await savingPicture({
    category,
    play_speed,
    sound_url: v.sound_url || null,
    name: v.name.trim(),
    emoji: (v.emoji || '').trim() || '🎁',
    asset_url: v.asset_url || null,
    price_coins: parsePrice(v.price_coins),
    duration_days: num(v.duration_days),
    status: (v.status || 'active').toLowerCase(),
    sort_order: num(v.sort_order) ?? 0,
    ...(v.locked === true ? { locked: true } : {}),
    ...(v.picture_url ? { picture_url: v.picture_url } : {}),
  }, (item) => supabase.from('store_items').insert(item).select().single()))
}

export async function updateStoreItem(id, v) {
  const patch = {}
  if (v.name !== undefined) patch.name = String(v.name).trim()
  if (v.emoji !== undefined) patch.emoji = String(v.emoji).trim() || '🎁'
  if (v.asset_url !== undefined) patch.asset_url = v.asset_url || null
  if (v.picture_url !== undefined) patch.picture_url = v.picture_url || null
  if (v.play_speed !== undefined) patch.play_speed = checkSpeed(v.play_speed)
  if (v.sound_url !== undefined) patch.sound_url = v.sound_url || null
  if (v.price_coins !== undefined) patch.price_coins = parsePrice(v.price_coins)
  if (v.locked !== undefined) patch.locked = !!v.locked
  if (v.duration_days !== undefined) patch.duration_days = num(v.duration_days)
  if (v.status !== undefined) patch.status = String(v.status).toLowerCase()
  if (v.sort_order !== undefined) patch.sort_order = num(v.sort_order) ?? 0
  if (patch.name === '') throw new Error('Name is required')
  if (patch.duration_days !== undefined && !(patch.duration_days > 0)) throw new Error('Duration must be at least 1 day')
  return unwrap(await savingPicture(patch, (p) => supabase.from('store_items').update(p).eq('id', id).select().single()))
}

/* Deleting also takes the item out of every user's Bag (user_items cascades) —
   disabling it instead only hides it from the Store. */
export async function deleteStoreItem(id) {
  const { error } = await supabase.from('store_items').delete().eq('id', id)
  if (error) throw error
}

/* How many users currently own an unexpired copy — shown before a delete. */
export async function countOwners(id) {
  const { count, error } = await supabase.from('user_items')
    .select('id', { count: 'exact', head: true })
    .eq('item_id', id)
    .gt('expires_at', new Date().toISOString())
  if (error) throw error
  return count || 0
}
