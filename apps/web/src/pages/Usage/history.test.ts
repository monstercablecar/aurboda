import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { usageChartRows, usageStart } from './history'

describe('Usage history ranges', () => {
  it('preserves short ranges and handles a rolling calendar year on leap day', () => {
    const end = new Date('2024-02-29T12:34:00Z')
    expect(usageStart('7', end).toISOString()).toBe('2024-02-23T00:00:00.000Z')
    expect(usageStart('30', end).toISOString()).toBe('2024-01-31T00:00:00.000Z')
    expect(usageStart('year', end).toISOString()).toBe('2023-02-28T00:00:00.000Z')
  })
  it('uses real coverage beyond ten years and bounds empty/future-only history to today', () => {
    const end = new Date('2026-12-01T12:34:00Z')
    expect(usageStart('all', end, '2009-03-14T18:03:00Z').toISOString()).toBe('2009-03-14T00:00:00.000Z')
    expect(usageStart('all', end, null).toISOString()).toBe('2026-12-01T00:00:00.000Z')
    expect(usageStart('all', end, '2027-01-01T00:00:00Z').toISOString()).toBe('2026-12-01T00:00:00.000Z')
  })
  it('groups calendar months across years without changing the total', () => {
    const rows = [
      { start: new Date('2024-12-31T00:00:00Z'), total_sec: 23 * 3600 },
      { start: new Date('2025-01-01T00:00:00Z'), total_sec: 3600 },
      { start: new Date('2025-01-02T00:00:00Z'), total_sec: 25 * 3600 },
      { start: new Date('2025-12-31T00:00:00Z'), total_sec: 7200 },
    ]
    expect(usageChartRows(rows, false)).toBe(rows)
    expect(usageChartRows(rows, true)).toEqual([
      { start: new Date('2024-12-01T00:00:00Z'), total_sec: 23 * 3600 },
      { start: new Date('2025-01-01T00:00:00Z'), total_sec: 26 * 3600 },
      { start: new Date('2025-12-01T00:00:00Z'), total_sec: 7200 },
    ])
    expect(usageChartRows(rows, true).reduce((sum, row) => sum + row.total_sec, 0)).toBe(
      rows.reduce((sum, row) => sum + row.total_sec, 0),
    )
    expect(usageChartRows([], true)).toEqual([])
  })
})

it('keeps local month boundaries and calendar-day ranges across daylight saving changes', () => {
  const output = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import { usageChartRows, usageStart } from './history.ts'
    const rows = usageChartRows([
      { start: new Date('2026-03-01T06:30:00Z'), total_sec: 82800 },
      { start: new Date('2026-03-01T07:30:00Z'), total_sec: 90000 },
    ], true)
    console.log(JSON.stringify({
      months: rows.map(row => [row.start.getFullYear(), row.start.getMonth() + 1, row.total_sec]),
      week: usageStart('7', new Date('2026-03-08T12:00:00Z')).toISOString(),
      year: usageStart('year', new Date('2026-03-08T12:00:00Z')).toISOString(),
    }))
  `,
    ],
    {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      env: { ...process.env, TZ: 'America/Denver' },
      encoding: 'utf8',
    },
  )
  expect(JSON.parse(output)).toEqual({
    months: [
      [2026, 2, 82800],
      [2026, 3, 90000],
    ],
    week: '2026-03-02T07:00:00.000Z',
    year: '2025-03-08T07:00:00.000Z',
  })
})
