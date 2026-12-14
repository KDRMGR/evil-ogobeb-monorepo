import test from 'node:test'
import assert from 'node:assert/strict'
import { withAdminNames, AGENCY_ADMIN_SEARCH_KEYS } from './agencyAdmins.js'

const rows = [{ id: 'a1', name: 'North' }, { id: 'a2', name: 'South' }, { id: 'a3', name: 'No chain' }]
const map = {
  a1: { agencyCode: 20001, subAdmin: 'Sam Sub', countryAdmin: 'Cora Country', globalAdmin: 'Gita Global' },
  a2: { agencyCode: 20002, subAdmin: 'Sam Sub', countryAdmin: 'Cora Country', globalAdmin: '' },
}

test('each agency gets the names of the Sub, Country and Global Admin above it', () => {
  const out = withAdminNames(rows, map)
  assert.deepEqual([out[0].subAdmin, out[0].countryAdmin, out[0].globalAdmin], ['Sam Sub', 'Cora Country', 'Gita Global'])
  assert.equal(out[0].name, 'North') // nothing else about the row changes
})

test('an admin the system does not know, or an agency not in the map, is an empty name (the table says Not assigned)', () => {
  const out = withAdminNames(rows, map)
  assert.equal(out[1].globalAdmin, '')
  assert.deepEqual([out[2].subAdmin, out[2].countryAdmin, out[2].globalAdmin], ['', '', ''])
})

test('a missing map or rows is harmless, and the three names are searchable', () => {
  assert.deepEqual(withAdminNames(rows, null).map((r) => r.subAdmin), ['', '', ''])
  assert.deepEqual(withAdminNames(null, map), [])
  assert.deepEqual(AGENCY_ADMIN_SEARCH_KEYS, ['subAdmin', 'countryAdmin', 'globalAdmin'])
})
