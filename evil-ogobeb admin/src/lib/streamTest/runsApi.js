import { supabase } from '../supabase.js'
import { isMissingFunction } from '../dbErrors.js'

/* Saved Stream Test runs (sabalive migration 20261111110000: table rtc_test_runs, functions save_rtc_test_runs / delete_rtc_test_batch). The page says "not installed" while they are missing. */
export const RUNS_NOT_INSTALLED = 'Saving results needs the database update 20261111110000_rtc_test_runs, which has not been applied to this project yet. You can still run the test and read the result here.'

/* A missing table (PostgREST PGRST205 / Postgres 42P01) or function. */
const isNotInstalled = (error) => !!error && (isMissingFunction(error) || error.code === 'PGRST205' || error.code === '42P01' || /rtc_test_runs/i.test(error.message || '') && /not find|does not exist|schema cache/i.test(error.message || ''))

export async function saveRuns(runs) {
  const { data, error } = await supabase.rpc('save_rtc_test_runs', { p_runs: runs })
  if (error) throw isNotInstalled(error) ? new Error(RUNS_NOT_INSTALLED) : error
  return data
}

export async function listRuns(limit = 300) {
  const { data, error } = await supabase.from('rtc_test_runs')
    .select('id, created_at, created_by, batch_id, provider, label, network_type, duration_s, ok, error, metrics, creator:created_by(name)')
    .order('created_at', { ascending: false }).limit(limit)
  if (error) throw isNotInstalled(error) ? new Error(RUNS_NOT_INSTALLED) : error
  return data || []
}

export async function deleteBatch(batchId) {
  const { data, error } = await supabase.rpc('delete_rtc_test_batch', { p_batch: batchId })
  if (error) throw isNotInstalled(error) ? new Error(RUNS_NOT_INSTALLED) : error
  return data
}
