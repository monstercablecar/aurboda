import { isHrZoneMetric, type MetricType } from '@aurboda/api-spec'

import { expandActivityTypes, getFirstActivityDay, getFirstMetricDay, getSourceFilter } from '../db/index.ts'
export interface ChartFirstDaySource {
  pattern: string
  source_type: 'metric' | 'activity_type'
  tz: string
}
export const getChartFirstDay = async (user: string, { pattern, source_type, tz }: ChartFirstDaySource) => {
  if (source_type === 'activity_type') {
    return getFirstActivityDay(user, await expandActivityTypes(user, [pattern]), tz)
  }
  const metric = pattern === 'zone2_weekly' || isHrZoneMetric(pattern as MetricType) ? 'heart_rate' : pattern
  return getFirstMetricDay(user, metric, getSourceFilter(metric), tz)
}
