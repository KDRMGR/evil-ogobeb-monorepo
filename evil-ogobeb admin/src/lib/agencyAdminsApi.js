import { getSalaryAgencyMap } from './salaryReport.js'
import { withAdminNames } from './agencyAdmins.js'

/* The agencies of `loadRows()` with the three admin names added (rules in agencyAdmins.js). If the chain cannot be read the list still loads: the names then say "Not assigned". */
export async function loadAgenciesWithAdmins(loadRows) {
  const [rows, map] = await Promise.all([loadRows(), getSalaryAgencyMap().catch(() => ({}))])
  return withAdminNames(rows, map)
}
