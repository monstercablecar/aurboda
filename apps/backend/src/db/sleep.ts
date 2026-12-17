import { reconcileSleep } from '../services/sleep-reconciliation.ts'
import { query } from './connection.ts'
import { mapActivityRow } from './row-mappers.ts'
import { getUserSettings } from './settings.ts'

/** Read all sleep candidates before windowing so preferences/overrides cannot vary by query range. */
export async function loadReconciledSleep(user: string) {
  const [result, settings] = await Promise.all([
    query(
      user,
      `SELECT a.*,
      (SELECT array_agg(target_id) FROM activity_override_targets WHERE override_id = a.id) AS override_target_ids
      FROM activities a WHERE activity_type IN ('sleep','nap')
        OR (source = 'aurboda' AND EXISTS (SELECT 1 FROM activity_override_targets WHERE override_id=a.id))`,
    ),
    getUserSettings(user),
  ])
  return reconcileSleep(result.rows.map(mapActivityRow), settings?.sleep_sources)
}
