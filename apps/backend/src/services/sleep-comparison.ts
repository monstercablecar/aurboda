import { sleepSourcePreferencesSchema, type SleepComparison } from '@aurboda/api-spec'

import { getUserSettings } from '../db/settings.ts'
import { loadReconciledSleep } from '../db/sleep.ts'
export async function compareSleep(user: string, start: Date, end: Date): Promise<SleepComparison> {
  const [{ decisions }, settings] = await Promise.all([loadReconciledSleep(user), getUserSettings(user)])
  return {
    preferences: sleepSourcePreferencesSchema.parse(settings?.sleep_sources ?? {}),
    sources: [...new Set(decisions.map((d) => d.source_key))].sort(),
    observations: decisions
      .filter(
        (d) =>
          !d.activity.deleted_at &&
          d.activity.start_time < end &&
          (d.activity.end_time ?? d.activity.start_time) >= start,
      )
      .map((d) => ({
        ...d.estimate,
        id: d.activity.id!,
        source_key: d.source_key,
        activity_type: d.activity.activity_type,
        start_time: d.activity.start_time.toISOString(),
        end_time: d.activity.end_time?.toISOString() ?? null,
        stages: d.estimate.stages.map((s) => ({
          start_time: s.startTime,
          end_time: s.endTime,
          stage: s.stage,
        })),
        included: d.included,
        reason: d.reason,
        conflicts_with: d.conflicts_with,
        meaningful_disagreement: d.meaningful_disagreement,
      })),
  }
}
