import type { Queryable } from '../db/pool.ts'
import type { ProductivityRecord } from '../db/types.ts'
/**
 * Rebuilds every screentime span activity from the productivity records'
 * current `resolved_category`, so a recategorization reaches the timeline:
 * spans are upserted under their v2 identity (reviving only system-retired rows)
 * and spans no longer produced by any record are
 * soft-deleted. Retyped v1 spans (external_id ending in the
 * joined category path) are folded into the v2 identity first, so the upsert
 * lands on them instead of creating a duplicate.
 */

import { query, withUserTransaction } from '../db/connection.ts'
import { getScreentimeCategories, insertActivities } from '../db/index.ts'
import { auditInfo } from './audit-log.ts'
import { allocateProductivity } from './productivity-union.ts'
import {
  buildScreentimeActivitySpans,
  isCategoryExcluded,
  spansToActivities,
} from './screentime-activities.ts'
import { ensureAllCategoriesHaveTypes } from './screentime-category-sync.ts'

export interface RebuildScreentimeSpansResult {
  upserted: number
  removed: number
  deduplicated: number
}

const SCREENTIME_SOURCES = ['rescuetime', 'activitywatch', 'android_usage']

const INSERT_BATCH_SIZE = 1000

const startMs = (alias: string) => `floor(extract(epoch from ${alias}.start_time) * 1000)::bigint`
const v1ExternalId = (alias: string) =>
  `${alias}.source || '_' || ${startMs(alias)} || '_' || (${alias}.data->>'category_path')`
const v2ExternalId = (alias: string) =>
  `${alias}.source || '_' || ${startMs(alias)} || '_' || ${alias}.activity_type`

const V1_EXTERNAL_ID = v1ExternalId('a')
const V2_EXTERNAL_ID = v2ExternalId('a')

// A top-level category whose name already is its slug (`games`) gives both identities the
// same string, so a v2 row would match the v1 predicate; such rows are left alone.

const foldV1Spans = async (tx: Queryable, protectedIds: string[]): Promise<number> => {
  const dedup = await query(
    tx,
    `UPDATE activities a SET deleted_at = NOW(), data = data || jsonb_build_object('screentime_retired_at', extract(epoch FROM NOW())::text)
        WHERE a.deleted_at IS NULL AND a.source = ANY($1::text[]) AND NOT (a.id = ANY($2::uuid[]))
          AND a.external_id = ${V1_EXTERNAL_ID} AND a.external_id <> ${V2_EXTERNAL_ID}
          AND EXISTS (SELECT 1 FROM activities b
                       WHERE b.id <> a.id AND b.deleted_at IS NULL AND b.source = a.source
                         AND b.external_id = ${V2_EXTERNAL_ID})`,
    [SCREENTIME_SOURCES, protectedIds],
  )
  // idx_activities_ext_id ignores deleted_at, so a v2 tombstone the rebuild does not produce, or a
  // second v1 row folding onto the same v2 id, would abort the rewrite; those v1 rows are left for
  // the stale sweep. Tombstones the rebuild does produce were revived already, so the dedup caught them.
  await query(
    tx,
    `UPDATE activities a SET external_id = ${V2_EXTERNAL_ID}
        WHERE a.deleted_at IS NULL AND a.source = ANY($1::text[]) AND NOT (a.id = ANY($2::uuid[]))
          AND a.external_id = ${V1_EXTERNAL_ID} AND a.external_id <> ${V2_EXTERNAL_ID}
          AND NOT EXISTS (SELECT 1 FROM activities b
                           WHERE b.source = a.source AND b.external_id = ${V2_EXTERNAL_ID})
          AND NOT EXISTS (SELECT 1 FROM activities c
                           WHERE c.id < a.id AND c.deleted_at IS NULL AND c.source = a.source
                             AND c.start_time = a.start_time AND c.activity_type = a.activity_type
                             AND c.external_id = ${v1ExternalId('c')})`,
    [SCREENTIME_SOURCES, protectedIds],
  )
  return dedup.rowCount ?? 0
}

// ORDER BY start_time is load-bearing: buildScreentimeActivitySpans merges adjacent records sequentially.
const loadCategorizedRecords = async (user: Queryable): Promise<ProductivityRecord[]> => {
  const result = await query(
    user,
    `SELECT id, device_name, source, start_time, end_time, activity, title, duration_sec, resolved_category
       FROM productivity
      WHERE resolved_category IS NOT NULL
        AND deleted_at IS NULL
      ORDER BY start_time`,
  )
  return result.rows.map((row) => ({
    id: row.id as string,
    device_name: row.device_name as string,
    activity: row.activity as string,
    duration_sec: row.duration_sec as number,
    end_time: new Date(row.end_time as string),
    resolved_category: row.resolved_category as string[],
    source: row.source as ProductivityRecord['source'],
    start_time: new Date(row.start_time as string),
    ...(row.title ? { title: row.title as string } : {}),
  }))
}

const reviveProducedSpans = async (user: Queryable, externalIds: string[]): Promise<void> => {
  for (let i = 0; i < externalIds.length; i += INSERT_BATCH_SIZE) {
    await query(
      user,
      `UPDATE activities a SET deleted_at = NULL, data = data - 'screentime_retired_at'
         FROM unnest($2::text[]) k(external_id)
        WHERE a.deleted_at IS NOT NULL AND a.data->>'screentime_retired_at' = extract(epoch FROM a.deleted_at)::text AND a.source = ANY($1::text[])
          AND a.external_id = k.external_id`,
      [SCREENTIME_SOURCES, externalIds.slice(i, i + INSERT_BATCH_SIZE)],
    )
  }
}

// Derived per-category types outlive a deleted category, so they are matched by their
// type definition too; otherwise an orphaned span would double-count its records' time.
// A span created after the cutoff came from a sync that landed after the record
// snapshot; the snapshot never saw its records, so it is left to the next rebuild.
const removeStaleSpans = async (user: Queryable, keepIds: string[], cutoff: Date): Promise<number> => {
  const result = await query(
    user,
    `UPDATE activities SET deleted_at = NOW(), data = data || jsonb_build_object('screentime_retired_at', extract(epoch FROM NOW())::text)
      WHERE deleted_at IS NULL AND source = ANY($1::text[])
        AND external_id IS NOT NULL AND created_at < $3
        AND (activity_type = 'screentime'
             OR activity_type IN (SELECT activity_type_name FROM screentime_categories
                                   WHERE activity_type_name IS NOT NULL)
             OR activity_type IN (SELECT name FROM activity_type_definitions
                                   WHERE display_category = 'productivity' AND NOT is_builtin))
        AND NOT EXISTS (SELECT 1 FROM unnest($2::uuid[]) k(id) WHERE k.id = activities.id)`,
    [SCREENTIME_SOURCES, keepIds, cutoff],
  )
  return result.rowCount ?? 0
}

type TimeWindow = { start: number; end: number }
const unionWindows = (windows: TimeWindow[]): TimeWindow[] => {
  const merged: TimeWindow[] = []
  for (const window of [...windows].sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1)
    if (last && window.start <= last.end) last.end = Math.max(last.end, window.end)
    else merged.push({ ...window })
  }
  return merged
}

const cutAroundWindows = (record: ProductivityRecord, windows: TimeWindow[]): ProductivityRecord[] => {
  let start = record.start_time.getTime()
  const end = record.end_time.getTime()
  let lo = 0,
    hi = windows.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (windows[mid].end <= start) lo = mid + 1
    else hi = mid
  }
  const pieces: ProductivityRecord[] = []
  const add = (from: number, to: number) => {
    if (to > from) {
      pieces.push({
        ...record,
        start_time: new Date(from),
        end_time: new Date(to),
        duration_sec: (to - from) / 1000,
      })
    }
  }
  for (let i = lo; i < windows.length && windows[i].start < end; i++) {
    add(start, Math.min(end, windows[i].start))
    start = Math.max(start, windows[i].end)
    if (start >= end) break
  }
  add(start, end)
  return pieces
}

export const rebuildScreentimeSpansInTransaction = async (
  user: Queryable,
  { now = () => new Date() }: { now?: () => Date } = {},
): Promise<RebuildScreentimeSpansResult> => {
  await lockScreentimeSpans(user)
  const categories = await getScreentimeCategories(user)
  await ensureAllCategoriesHaveTypes(user, categories)

  const protectedRows = await query<{
    id: string
    source: string
    external_id: string
    activity_type: string
    deleted: boolean
    start_time: Date
    end_time: Date
  }>(
    user,
    `SELECT id, source, external_id, activity_type, deleted_at IS NOT NULL AS deleted, start_time, end_time FROM activities a
      WHERE source = ANY($1::text[]) AND data ? 'category_path'
        AND ( (deleted_at IS NOT NULL AND data->>'screentime_retired_at'
                  IS DISTINCT FROM extract(epoch FROM deleted_at)::text)
          OR EXISTS (SELECT 1 FROM activity_override_targets WHERE target_id=a.id)
          OR EXISTS (SELECT 1 FROM notes WHERE entity_type='activity' AND entity_id=a.id::text)
)
      ORDER BY start_time, id FOR UPDATE OF a`,
    [SCREENTIME_SOURCES],
  )
  const protectedIds = protectedRows.rows.map((r) => r.id)
  const cutoff = now()
  const records = await loadCategorizedRecords(user)
  const excluded = categories.filter((c) => c.exclude_from_screentime).map((c) => c.name)
  const allocated = allocateProductivity(
    records.filter((r) => !isCategoryExcluded(r.resolved_category ?? [], excluded)),
  )
  const produced = new Set(
    spansToActivities(buildScreentimeActivitySpans(allocated, categories, 0)).map(
      (a) => `${a.source}|${a.external_id}`,
    ),
  )
  const types = new Map(categories.map((c) => [c.name.join(' > '), c.activity_type_name ?? 'screentime']))
  const globalBarriers = protectedRows.rows.filter((r) => !r.deleted)
  const scoped = new Map<string, TimeWindow[]>()
  for (const row of protectedRows.rows) {
    // Older rebuilds left unmarked tombstones. Preserve their exact identity without
    // masking a legitimate replacement span created under another identity.
    if (!row.deleted || !produced.has(`${row.source}|${row.external_id}`)) continue
    const key = `${row.source}|${row.activity_type}`
    const windows = scoped.get(key) ?? []
    windows.push({ start: row.start_time.getTime(), end: row.end_time.getTime() })
    scoped.set(key, windows)
  }
  const global = globalBarriers.map((r) => ({ start: r.start_time.getTime(), end: r.end_time.getTime() }))
  const fallback = unionWindows(global)
  for (const [key, windows] of scoped) scoped.set(key, unionWindows([...global, ...windows]))
  const included = allocated.flatMap((record) =>
    cutAroundWindows(
      record,
      scoped.get(
        `${record.source}|${types.get(record.resolved_category?.join(' > ') ?? '') ?? 'screentime'}`,
      ) ?? fallback,
    ),
  )

  const activities = spansToActivities(buildScreentimeActivitySpans(included, categories, 0))

  await reviveProducedSpans(
    user,
    activities.flatMap((a) => (a.external_id ? [a.external_id] : [])),
  )
  const deduplicated = await foldV1Spans(user, protectedIds)

  const keepIds: string[] = protectedRows.rows.filter((r) => !r.deleted).map((r) => r.id)
  for (let i = 0; i < activities.length; i += INSERT_BATCH_SIZE) {
    const inserted = await insertActivities(user, activities.slice(i, i + INSERT_BATCH_SIZE))
    for (const key of inserted) keepIds.push(key.id)
  }

  const removed = await removeStaleSpans(user, keepIds, cutoff)
  const upserted = keepIds.length

  return { deduplicated, removed, upserted }
}

// Every caller takes this lock before its source-specific projection lock.
export const lockScreentimeSpans = (tx: Queryable) =>
  query(tx, "SELECT pg_advisory_xact_lock(hashtext('aurboda:screentime:spans'))")

export const auditScreentimeRebuild = (user: string, result: RebuildScreentimeSpansResult) =>
  result.upserted || result.removed || result.deduplicated
    ? auditInfo(user, 'data', 'Rebuilt screentime spans', { ...result })
    : Promise.resolve()

export const rebuildScreentimeSpans = async (
  user: string,
  options: { now?: () => Date } = {},
): Promise<RebuildScreentimeSpansResult> => {
  const result = await withUserTransaction(user, (tx) => rebuildScreentimeSpansInTransaction(tx, options))
  await auditScreentimeRebuild(user, result)
  return result
}
