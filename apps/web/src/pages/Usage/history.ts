import { startOfDay, startOfMonth, subDays, subYears } from 'date-fns'

export type UsagePeriod = '7' | '30' | 'year' | 'all'
export interface UsageChartRow {
  start: Date
  total_sec: number
}

export const usageStart = (period: UsagePeriod, end: Date, earliest?: string | null): Date => {
  if (period === 'year') return startOfDay(subYears(end, 1))
  if (period === 'all') {
    return startOfDay(earliest && new Date(earliest) < end ? new Date(earliest) : end)
  }
  return startOfDay(subDays(end, Number(period) - 1))
}

export const usageChartRows = (rows: UsageChartRow[], monthly: boolean): UsageChartRow[] => {
  if (!monthly) return rows
  const months = new Map<number, UsageChartRow>()
  for (const row of rows) {
    const start = startOfMonth(row.start)
    const key = start.getTime()
    const month = months.get(key) ?? { start, total_sec: 0 }
    month.total_sec += row.total_sec
    months.set(key, month)
  }
  return [...months.values()].sort((a, b) => a.start.getTime() - b.start.getTime())
}
