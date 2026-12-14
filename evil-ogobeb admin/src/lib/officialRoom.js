import { supabase } from './supabase.js'
import { isOfficialRoomsMissing, shapeRooms } from './officialRoomRules.js'

/* The official 24/7 audio room (sabalive migration 20261208150000). A Master / Super Admin opens it for an app account, chooses its room admins and closes it; the database checks the role every time. */

/* every official room that is open, with its admins; null while the project does not have the update */
export async function listOfficialRooms() {
  const rooms = await supabase.from('official_rooms')
    .select('stream_id, stream:live_streams!inner(id, title, status, seat_count, viewer_count, host_id, host:profiles!live_streams_host_id_fkey(id, name, username, display_id))')
    .eq('stream.status', 'live')
  if (rooms.error) {
    if (isOfficialRoomsMissing(rooms.error)) return null
    throw rooms.error
  }
  const hostIds = (rooms.data || []).map((r) => r.stream?.host_id).filter(Boolean)
  if (!hostIds.length) return []
  const admins = await supabase.from('live_room_admins')
    .select('host_id, admin:profiles!live_room_admins_admin_id_fkey(id, name, username, display_id)')
    .in('host_id', hostIds)
  if (admins.error) throw admins.error
  return shapeRooms(rooms.data, admins.data)
}

export async function openOfficialRoom(hostId, title, seats) {
  const { data, error } = await supabase.rpc('admin_open_official_room', { p_host: hostId, p_title: String(title || '').trim(), p_seats: Number(seats) })
  if (error) throw error
  return data
}

export async function setOfficialRoomAdmin(streamId, adminId, on) {
  const { error } = await supabase.rpc('admin_set_official_room_admin', { p_stream: streamId, p_admin: adminId, p_on: !!on })
  if (error) throw error
}
