/** Explicit sleep projection for SQL chart/trend consumers; never writes activities. */
import type { QueryResultRow } from 'pg'

import { query } from '../db/index.ts'
import { loadReconciledSleep } from '../db/sleep.ts'

export async function querySleepAware<T extends QueryResultRow = QueryResultRow>(
  user: string,
  sql: string,
  params: unknown[] = [],
) {
  if (!/\b(?:FROM|JOIN) activities\b/i.test(sql)) return query<T>(user, sql, params)
  const { sessions, decisions } = await loadReconciledSleep(user)
  if (!decisions.length) return query<T>(user, sql, params)
  const projected = sessions.map((a) => ({ ...a, superseded_by: null }))
  const n = params.length + 1
  const cte = `activities AS (
    SELECT a.* FROM public.activities a WHERE activity_type NOT IN ('sleep','nap')
    UNION ALL SELECT (jsonb_populate_record(NULL::public.activities, value)).*
    FROM jsonb_array_elements($${n}::jsonb)
  )`
  // Sleep analytics use known asleep minutes; unknown never becomes time in bed.
  const seconds = `(CASE WHEN activity_type IN ('sleep','nap') THEN (data->'_sleep_reconciliation'->>'total_sleep_minutes')::double precision * 60 ELSE EXTRACT(EPOCH FROM (end_time - start_time)) END)`
  sql = sql.replaceAll('EXTRACT(EPOCH FROM (end_time - start_time))', seconds)
  sql = sql.replaceAll(
    "EXTRACT(EPOCH FROM (COALESCE(end_time, start_time + interval '1 hour') - start_time))",
    `(CASE WHEN activity_type IN ('sleep','nap') THEN (data->'_sleep_reconciliation'->>'total_sleep_minutes')::double precision * 60 ELSE EXTRACT(EPOCH FROM (COALESCE(end_time, start_time + interval '1 hour') - start_time)) END)`,
  )
  // Attribute sleep blocks to their end date in the requested bucket timezone.
  sql = sql.replaceAll(
    /\bstart_time\b/g,
    "(CASE WHEN activity_type IN ('sleep','nap') THEN end_time ELSE start_time END)",
  )
  const trimmed = sql.trimStart()
  sql = /^WITH RECURSIVE\b/i.test(trimmed)
    ? trimmed.replace(/^WITH RECURSIVE\b/i, `WITH RECURSIVE ${cte},`)
    : /^WITH\b/i.test(trimmed)
      ? trimmed.replace(/^WITH\b/i, `WITH ${cte},`)
      : `WITH ${cte} ${sql}`
  return query<T>(user, sql, [...params, JSON.stringify(projected)])
}
