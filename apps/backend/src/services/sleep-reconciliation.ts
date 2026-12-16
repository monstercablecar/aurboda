/** Pure, reversible sleep interpretation. Never mutates device measurements. */
import type { SleepSourcePreferences } from '@aurboda/api-spec'

import type { Activity, MergedActivity } from '../db/types.ts'

export const isSleep = (a: Pick<Activity, 'activity_type'>): boolean =>
  ['sleep', 'nap'].includes(a.activity_type)
export const sleepSource = (a: Activity): string => {
  if (a.source !== 'health_connect') return a.source
  const metadata = a.data?.metadata as Record<string, unknown> | undefined
  return typeof metadata?.dataOrigin === 'string' ? `health_connect:${metadata.dataOrigin}` : a.source
}
export interface NormalizedStage {
  startTime: string
  endTime: string
  stage: number
}
export interface SleepEstimate {
  stages: NormalizedStage[]
  total_sleep_minutes: number | null
  awake_minutes: number
  unknown_minutes: number
  conflicting_minutes: number
  time_in_bed_minutes: number | null
}
const asleep = new Set([2, 4, 5, 6])
const awake = new Set([1, 3, 7])
const ms = (value: unknown): number => (typeof value === 'string' ? Date.parse(value) : NaN)

// eslint-disable-next-line complexity -- Explicit branches preserve sleep evidence, missingness and source precedence.
export function estimateSleep(a: Activity): SleepEstimate {
  const start = a.start_time.getTime(),
    end = a.end_time?.getTime() ?? NaN
  const span = end - start
  const result: SleepEstimate = {
    stages: [],
    total_sleep_minutes: null,
    awake_minutes: 0,
    unknown_minutes: 0,
    conflicting_minutes: 0,
    time_in_bed_minutes: Number.isFinite(span) && span > 0 ? span / 60000 : null,
  }
  if (result.time_in_bed_minutes === null) return result
  const raw = Array.isArray(a.data?.stages) ? a.data.stages : []
  const intervals = raw.flatMap((s: Record<string, unknown>) => {
    if (!s || typeof s !== 'object') return []
    const from = Math.max(start, ms(s.startTime)),
      to = Math.min(end, ms(s.endTime))
    return Number.isFinite(from) && Number.isFinite(to) && to > from && typeof s.stage === 'number'
      ? [{ from, to, stage: s.stage }]
      : []
  })
  const boundaries = [...new Set([start, end, ...intervals.flatMap((s) => [s.from, s.to])])].sort(
    (left, right) => left - right,
  )
  let sleeping = 0
  for (let i = 1; i < boundaries.length; i++) {
    const from = boundaries[i - 1],
      to = boundaries[i],
      minutes = (to - from) / 60000
    const classes = new Set(intervals.filter((s) => s.from < to && s.to > from).map((s) => s.stage))
    const sleepClasses = [...classes].filter((s) => asleep.has(s))
    const isAwake = [...classes].some((s) => awake.has(s))
    if (classes.size > 1) result.conflicting_minutes += minutes
    const stage = isAwake ? 1 : sleepClasses.length > 1 ? 2 : (sleepClasses[0] ?? 0)
    if (isAwake) result.awake_minutes += minutes
    else if (stage) sleeping += minutes
    else result.unknown_minutes += minutes
    if (stage) {
      result.stages.push({
        startTime: new Date(from).toISOString(),
        endTime: new Date(to).toISOString(),
        stage,
      })
    }
  }
  if (result.stages.length) {
    result.total_sleep_minutes = sleeping > 0 || result.unknown_minutes === 0 ? sleeping : null
  } else {
    const garmin = ['deep_sleep_seconds', 'light_sleep_seconds', 'rem_sleep_seconds'].map((k) => a.data?.[k])
    const garminTotal = garmin.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
      ? (garmin as number[]).reduce((sum, v) => sum + v, 0)
      : undefined
    const reported = a.data?.total_sleep_duration ?? garminTotal
    if (
      typeof reported === 'number' &&
      Number.isFinite(reported) &&
      reported >= 0 &&
      reported <= span / 1000
    ) {
      result.total_sleep_minutes = reported / 60
    } else if (['manual', 'aurboda'].includes(a.source)) result.total_sleep_minutes = span / 60000
  }
  return result
}

export interface SleepDecision {
  activity: Activity
  source_key: string
  estimate: SleepEstimate
  included: boolean
  reason:
    | 'selected'
    | 'excluded_source'
    | 'fallback_disabled'
    | 'manual_override'
    | 'transport_duplicate'
    | 'competing_observation'
    | 'invalid_interval'
    | 'deleted'
  conflicts_with: string[]
  meaningful_disagreement: boolean
}
const overlap = (a: Activity, b: Activity): boolean =>
  a.start_time < (b.end_time ?? b.start_time) && b.start_time < (a.end_time ?? a.start_time)
const identity = (a: Activity): string | undefined => {
  const metadata = a.data?.metadata as Record<string, unknown> | undefined
  if (a.source === 'health_connect' && typeof metadata?.id === 'string') return `hc:${metadata.id}`
  return a.external_id ? `${a.source}:${a.external_id}` : undefined
}
const stableKey = (a: Activity): string =>
  `${sleepSource(a)}|${identity(a) ?? ''}|${a.start_time.toISOString()}|${a.id ?? ''}`
const revision = (a: Activity): number => {
  const metadata = a.data?.metadata as Record<string, unknown> | undefined
  return ms(metadata?.lastModifiedTime) || Number(metadata?.clientRecordVersion) || 0
}
// eslint-disable-next-line complexity -- Explicit branches preserve sleep evidence, missingness and source precedence.
export function reconcileSleep(
  input: Activity[],
  preferences?: Partial<SleepSourcePreferences>,
): { sessions: MergedActivity[]; decisions: SleepDecision[] } {
  const order = preferences?.source_order ?? [],
    excluded = new Set(preferences?.excluded_sources ?? [])
  const manual = (a: Activity) => ['aurboda', 'manual'].includes(a.source)
  const rank = (a: Activity): number =>
    manual(a) ? -1 : order.includes(sleepSource(a)) ? order.indexOf(sleepSource(a)) : order.length
  // Resolve explicit overrides globally, even when moved outside the requested window or retyped.
  const targets = new Set(
    input.filter((a) => !a.deleted_at && a.source === 'aurboda').flatMap((a) => a.override_target_ids ?? []),
  )
  const targetIdentities = new Set(
    input
      .filter((a) => a.id && targets.has(a.id))
      .map(identity)
      .filter(Boolean),
  )
  const sorted = input
    .filter(isSleep)
    .toSorted(
      (a, b) =>
        rank(a) - rank(b) ||
        sleepSource(a).localeCompare(sleepSource(b)) ||
        revision(b) - revision(a) ||
        stableKey(a).localeCompare(stableKey(b)),
    )
  const decisions: SleepDecision[] = [],
    selected: SleepDecision[] = [],
    identities = new Set<string>()
  for (const activity of sorted) {
    const source_key = sleepSource(activity),
      estimate = estimateSleep(activity)
    const conflicts = selected.filter((s) => overlap(activity, s.activity))
    const id = identity(activity)
    let reason: SleepDecision['reason'] = 'selected'
    if (activity.deleted_at) reason = 'deleted'
    else if (
      (activity.id && targets.has(activity.id)) ||
      (identity(activity) && targetIdentities.has(identity(activity)))
    ) {
      reason = 'manual_override'
    } else if (excluded.has(source_key) && !manual(activity)) reason = 'excluded_source'
    else if (
      !manual(activity) &&
      order.length &&
      !order.includes(source_key) &&
      preferences?.allow_unlisted_fallback === false
    ) {
      reason = 'fallback_disabled'
    } else if (estimate.time_in_bed_minutes === null) reason = 'invalid_interval'
    else if (id && identities.has(id)) reason = 'transport_duplicate'
    else if (conflicts.length) reason = 'competing_observation'
    const decision: SleepDecision = {
      activity,
      source_key,
      estimate,
      included: reason === 'selected',
      reason,
      conflicts_with: conflicts.flatMap((s) => s.activity.id ?? []),
      meaningful_disagreement: conflicts.some(
        (s) =>
          Math.max(
            estimate.total_sleep_minutes !== null && s.estimate.total_sleep_minutes !== null
              ? Math.abs(estimate.total_sleep_minutes - s.estimate.total_sleep_minutes)
              : 0,
            Math.abs(activity.start_time.getTime() - s.activity.start_time.getTime()) / 60000,
            Math.abs((activity.end_time?.getTime() ?? 0) - (s.activity.end_time?.getTime() ?? 0)) / 60000,
          ) > (preferences?.disagreement_minutes ?? 30),
      ),
    }
    decisions.push(decision)
    if (id && !['deleted', 'manual_override'].includes(reason)) identities.add(id)
    if (decision.included) selected.push(decision)
  }
  const sessions = selected
    .map((d) => ({
      ...d.activity,
      superseded_by: undefined,
      data: {
        ...d.activity.data,
        stages: d.estimate.stages,
        _sleep_reconciliation: { ...d.estimate, stages: undefined, source_key: d.source_key, version: 1 },
      },
    }))
    .sort(
      (a, b) => a.start_time.getTime() - b.start_time.getTime() || stableKey(a).localeCompare(stableKey(b)),
    )
  return { sessions, decisions }
}
