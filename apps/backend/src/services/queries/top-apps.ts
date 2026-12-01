import type { TopApps } from '@aurboda/api-spec'

import { getProductivity, getScreentimeCategories, type ProductivityRecord } from '../../db/index.ts'
import { getAndroidUsageAppLabels } from '../android-usage.ts'
import { allocateProductivity } from '../productivity-union.ts'

export interface TopAppsDeps {
  getAndroidUsageAppLabels: typeof getAndroidUsageAppLabels
  getProductivity: typeof getProductivity
  getScreentimeCategories: typeof getScreentimeCategories
}

const hours = (seconds: number): number => Math.round(seconds / 360) / 10

const isExcluded = (record: ProductivityRecord, excludedPaths: Set<string>): boolean => {
  const path = record.resolved_category ?? []
  return path.some((_, i) => excludedPaths.has(path.slice(0, i + 1).join(' > ')))
}

/** Screen time per app over `[start, end]`, without the records whose category (or a parent of it) is excluded. */
export const getTopApps = async (
  user: string,
  window: { start: Date; end: Date },
  limit: number,
  deps: TopAppsDeps = { getAndroidUsageAppLabels, getProductivity, getScreentimeCategories },
): Promise<TopApps> => {
  const [records, categories] = await Promise.all([
    deps.getProductivity(user, window.start, window.end),
    deps.getScreentimeCategories(user),
  ])
  const excludedPaths = new Set(
    categories.filter((c) => c.exclude_from_screentime).map((c) => c.name.join(' > ')),
  )
  const seconds = new Map<string, number>()
  for (const record of allocateProductivity(
    records.filter((r) => !isExcluded(r, excludedPaths)),
    window.start,
    window.end,
  )) {
    if (!record.activity || isExcluded(record, excludedPaths)) continue
    seconds.set(record.activity, (seconds.get(record.activity) ?? 0) + record.duration_sec)
  }
  const ranked = [...seconds].sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
  const top = ranked.slice(0, limit)
  const nativePackages = new Set(
    records.filter((record) => record.source === 'android_usage').map((record) => record.activity),
  )
  const packages = top.map(([name]) => name).filter((name) => nativePackages.has(name))
  const labels =
    packages.length > 0 ? await deps.getAndroidUsageAppLabels(user, packages) : new Map<string, string>()
  return {
    distinct_apps: seconds.size,
    items: top.map(([name, sec]) => ({
      hours: hours(sec),
      name,
      ...(labels.has(name) ? { display_name: labels.get(name) } : {}),
    })),
    total_hours: hours(ranked.reduce((total, [, sec]) => total + sec, 0)),
  }
}
