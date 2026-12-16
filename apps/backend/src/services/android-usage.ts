import type { AndroidUsageStatusResponse, SyncAndroidUsageBody } from '@aurboda/api-spec'

import type { ProductivityRecord } from '../db/types.ts'

import { query, withUserTransaction } from '../db/connection.ts'
import { getScreentimeCategories } from '../db/index.ts'
import { insertProductivity } from '../db/productivity.ts'
import {
  auditScreentimeRebuild,
  lockScreentimeSpans,
  rebuildScreentimeSpansInTransaction,
} from './rebuild-screentime-spans.ts'
import { categorizeRecords, compileRules } from './screentime-categories.ts'

export const importAndroidUsage = async (user: string, body: SyncAndroidUsageBody) => {
  const records: ProductivityRecord[] = body.sessions
    .filter((session) => !session.retracted)
    .map((session) => ({
      source: 'android_usage',
      device_name: body.device_id,
      activity: session.package_name,
      start_time: new Date(session.start),
      end_time: new Date(session.end),
      duration_sec: Math.round((Date.parse(session.end) - Date.parse(session.start)) / 1000),
      is_mobile: true,
    }))
  const spans = await withUserTransaction(user, async (tx) => {
    await lockScreentimeSpans(tx)
    const categories = await getScreentimeCategories(tx)
    categorizeRecords(records, compileRules(categories))
    await tx.query("SELECT pg_advisory_xact_lock(hashtext('android_usage_projection'))")
    for (const session of body.sessions) {
      await tx.query(
        `INSERT INTO android_usage_observations(device_id,package_name,start_time,end_time,observation)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT(device_id,package_name,start_time)
        DO UPDATE SET end_time=EXCLUDED.end_time,observation=EXCLUDED.observation,updated_at=NOW()`,
        [body.device_id, session.package_name, session.start, session.end, JSON.stringify(session)],
      )
    }
    for (const session of body.sessions) {
      if (session.retracted) {
        await tx.query(
          `UPDATE productivity SET deleted_at=NOW(),native_usage_retracted=TRUE
          WHERE source='android_usage' AND device_name=$1 AND activity=$2 AND start_time=$3 AND deleted_at IS NULL`,
          [body.device_id, session.package_name, session.start],
        )
      } else {
        await tx.query(
          `UPDATE productivity SET deleted_at=NULL,native_usage_retracted=FALSE
          WHERE source='android_usage' AND device_name=$1 AND activity=$2 AND start_time=$3 AND native_usage_retracted`,
          [body.device_id, session.package_name, session.start],
        )
      }
    }
    if (records.length > 0) await insertProductivity(user, records, tx)
    return rebuildScreentimeSpansInTransaction(tx)
  })
  await auditScreentimeRebuild(user, spans)
  return { success: true, batch_id: body.batch_id, records_stored: body.sessions.length }
}

export const getAndroidUsageStatus = async (user: string): Promise<AndroidUsageStatusResponse> => {
  const result = await query(
    user,
    `SELECT device_id,COUNT(*)::int AS sessions_total,
    MIN(start_time) AS earliest,MAX(end_time) AS latest,MAX(updated_at) AS last_received
    FROM android_usage_observations WHERE COALESCE((observation->>'retracted')::boolean,FALSE)=FALSE GROUP BY device_id ORDER BY device_id`,
  )
  return {
    success: true,
    devices: result.rows.map((r) => ({
      device_id: r.device_id,
      sessions_total: r.sessions_total,
      earliest: r.earliest?.toISOString() ?? null,
      latest: r.latest?.toISOString() ?? null,
      last_received: r.last_received?.toISOString() ?? null,
    })),
  }
}

// Use one explicit trim set in SQL so label selection and returned text agree across database locales.
const appLabelWhitespace =
  '\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff'

export const getAndroidUsageAppLabels = async (
  user: string,
  packages: string[],
): Promise<Map<string, string>> => {
  if (packages.length === 0) return new Map()
  const result = await query(
    user,
    `WITH labels AS (
       SELECT package_name, btrim(observation->>'app_label', $2::text) AS app_label,
              start_time, updated_at, device_id
       FROM android_usage_observations
       WHERE package_name = ANY($1::text[])
         AND COALESCE((observation->>'retracted')::boolean, FALSE) = FALSE
         AND jsonb_typeof(observation->'app_label') = 'string'
     )
     SELECT DISTINCT ON (package_name) package_name, app_label
     FROM labels WHERE app_label <> ''
     ORDER BY package_name, start_time DESC, updated_at DESC, device_id`,
    [packages, appLabelWhitespace],
  )
  return new Map(result.rows.map((row) => [row.package_name, row.app_label]))
}
