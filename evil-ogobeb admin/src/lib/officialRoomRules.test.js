import test from 'node:test'
import assert from 'node:assert/strict'
import { checkRoomForm, checkNewAdmin, isOfficialRoomsMissing, shapeRooms, personLabel, SEAT_CHOICES, MAX_ROOM_ADMINS } from './officialRoomRules.js'

test('a room needs an account, a title and one of the seat counts', () => {
  assert.match(checkRoomForm({ hostId: '', title: 'x', seats: 8 }), /account/)
  assert.match(checkRoomForm({ hostId: 'h', title: '   ', seats: 8 }), /title/)
  assert.match(checkRoomForm({ hostId: 'h', title: 'x'.repeat(81), seats: 8 }), /too long/)
  assert.match(checkRoomForm({ hostId: 'h', title: 'x', seats: 5 }), /seats/)
  for (const seats of SEAT_CHOICES) assert.equal(checkRoomForm({ hostId: 'h', title: 'Official', seats: String(seats) }), '')
})

test('who can be added as an admin', () => {
  const admins = Array.from({ length: MAX_ROOM_ADMINS }, (_, i) => ({ id: `a${i}` }))
  assert.match(checkNewAdmin({ adminId: '', hostId: 'h' }), /Search/)
  assert.match(checkNewAdmin({ adminId: 'h', hostId: 'h' }), /own account/)
  assert.match(checkNewAdmin({ adminId: 'a0', hostId: 'h', admins }), /already/)
  assert.match(checkNewAdmin({ adminId: 'new', hostId: 'h', admins }), /up to 5/)
  assert.equal(checkNewAdmin({ adminId: 'new', hostId: 'h', admins: admins.slice(1) }), '')
})

test('a project without the database update is told apart from a real failure', () => {
  assert.equal(isOfficialRoomsMissing({ code: 'PGRST205', message: "Could not find the table 'public.official_rooms' in the schema cache" }), true)
  assert.equal(isOfficialRoomsMissing({ code: '42P01', message: 'relation "public.official_rooms" does not exist' }), true)
  assert.equal(isOfficialRoomsMissing({ message: 'permission denied for table official_rooms' }), false)
  assert.equal(isOfficialRoomsMissing({ message: 'network error' }), false)
})

test('open rooms get their own account\'s admins; ended rooms are not listed', () => {
  const rooms = shapeRooms(
    [
      { stream: { id: 's1', title: 'Official', status: 'live', seat_count: 8, viewer_count: 3, host_id: 'h1', host: { id: 'h1', name: 'SabaLive', username: 'saba', display_id: 100 } } },
      { stream: { id: 's2', title: 'Old', status: 'ended', seat_count: 8, viewer_count: 0, host_id: 'h2', host: null } },
    ],
    [
      { host_id: 'h1', admin: { id: 'a1', name: 'Asha', username: '', display_id: 101 } },
      { host_id: 'h2', admin: { id: 'a2', name: 'Other', username: 'o', display_id: 102 } },
      { host_id: 'h1', admin: null },
    ],
  )
  assert.equal(rooms.length, 1)
  assert.equal(rooms[0].watching, 3)
  assert.deepEqual(rooms[0].admins.map((a) => a.id), ['a1'])
  assert.equal(personLabel(rooms[0].host), 'SabaLive · @saba · ID 100')
  assert.equal(personLabel(rooms[0].admins[0]), 'Asha · ID 101')
})
