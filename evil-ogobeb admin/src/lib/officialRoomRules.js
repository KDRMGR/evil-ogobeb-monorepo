/* The official 24/7 audio room (sabalive migration 20261208150000): the pure rules, tested in officialRoomRules.test.js. The database enforces all of them again. */
export const SEAT_CHOICES = [4, 8, 12, 16]
export const MAX_ROOM_ADMINS = 5
export const MAX_ROOM_TITLE = 80

/* why the room cannot be opened yet ('' when it can) */
export function checkRoomForm({ hostId, title, seats }) {
  if (!hostId) return 'Choose the account the room belongs to.'
  const t = String(title || '').trim()
  if (!t) return 'Give the room a title.'
  if (t.length > MAX_ROOM_TITLE) return `The title is too long (${MAX_ROOM_TITLE} characters at most).`
  if (!SEAT_CHOICES.includes(Number(seats))) return 'Choose the number of seats.'
  return ''
}

/* why this person cannot be added as an admin ('' when they can) */
export function checkNewAdmin({ adminId, hostId, admins = [] }) {
  if (!adminId) return 'Search for the person first.'
  if (adminId === hostId) return 'That is the room\'s own account.'
  if (admins.some((a) => a.id === adminId)) return 'That person is already an admin.'
  if (admins.length >= MAX_ROOM_ADMINS) return `A room can have up to ${MAX_ROOM_ADMINS} admins. Remove one first.`
  return ''
}

/* the database does not have the update yet: the card is then not shown at all */
export function isOfficialRoomsMissing(error) {
  const text = `${error?.code || ''} ${error?.message || ''}`
  return /official_rooms/i.test(text) && /PGRST20\d|42P01|could not find|does not exist|schema cache/i.test(text)
}

/* the rows of official_rooms with their live, joined with each account's admins; ended rooms are left out */
export function shapeRooms(rows, adminRows) {
  const person = (p) => ({ id: p?.id || '', name: p?.name || 'Unknown', username: p?.username || '', displayId: p?.display_id ?? '' })
  return (rows || [])
    .filter((r) => r.stream && r.stream.status === 'live')
    .map((r) => ({
      id: r.stream.id,
      title: r.stream.title,
      seats: r.stream.seat_count,
      watching: Number(r.stream.viewer_count || 0),
      hostId: r.stream.host_id,
      host: person(r.stream.host),
      admins: (adminRows || []).filter((a) => a.host_id === r.stream.host_id && a.admin).map((a) => person(a.admin)),
    }))
}

export const personLabel = (p) => [p.name, p.username && `@${p.username}`, p.displayId !== '' && `ID ${p.displayId}`].filter(Boolean).join(' · ')
