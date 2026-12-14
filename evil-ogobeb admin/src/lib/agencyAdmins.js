/* The admins above each agency, by NAME (Sub Admin, Country Admin, Global Admin), for the Agency lists. The names come from salary_agency_map() (the same
   chain the Salary exports use), which the database limits to the agencies the signed-in account can see. An agency whose admin the system does not know
   has an empty name here; the table says "Not assigned" (cells.jsx adminCol). */
export const withAdminNames = (rows, map) => (rows || []).map((r) => {
  const m = (map && map[r.id]) || {}
  return { ...r, subAdmin: m.subAdmin || '', countryAdmin: m.countryAdmin || '', globalAdmin: m.globalAdmin || '' }
})

export const AGENCY_ADMIN_SEARCH_KEYS = ['subAdmin', 'countryAdmin', 'globalAdmin']
