import { beforeEach, describe, expect, test, vi } from 'vitest'

import type { ProductivityRecord, ScreentimeCategory } from '../../db/index.ts'

import { getTopApps, type TopAppsDeps } from './top-apps.ts'

let cursor = new Date('2026-10-02T00:00:00Z').getTime()
beforeEach(() => {
  cursor = new Date('2026-10-02T00:00:00Z').getTime()
})
const record = (activity: string, minutes: number, resolved_category?: string[]): ProductivityRecord => {
  const start = cursor
  cursor += minutes * 60000
  return {
    activity,
    duration_sec: minutes * 60,
    start_time: new Date(start),
    end_time: new Date(cursor),
    resolved_category,
  }
}

const category = (name: string[], exclude_from_screentime?: boolean): ScreentimeCategory => ({
  created_at: new Date(0),
  exclude_from_screentime,
  id: name.join('/'),
  ignore_case: true,
  name,
  rule_type: 'none',
  sort_order: 0,
  updated_at: new Date(0),
})

const deps = (records: ProductivityRecord[], categories: ScreentimeCategory[] = []): TopAppsDeps => ({
  getAndroidUsageAppLabels: vi.fn().mockResolvedValue(new Map()),
  getProductivity: vi.fn().mockResolvedValue(records),
  getScreentimeCategories: vi.fn().mockResolvedValue(categories),
})

const window = { end: new Date('2026-11-01T00:00:00Z'), start: new Date('2026-10-01T00:00:00Z') }

describe('getTopApps', () => {
  test('sums the hours per app, most used first, to the limit', async () => {
    const d = deps([
      record('Firefox', 90),
      record('Terminal', 60),
      record('Firefox', 30),
      record('Slack', 10),
    ])

    const top = await getTopApps('u', window, 2, d)

    expect(top).toEqual({
      distinct_apps: 3,
      items: [
        { hours: 2, name: 'Firefox' },
        { hours: 1, name: 'Terminal' },
      ],
      total_hours: 3.2,
    })
    expect(d.getProductivity).toHaveBeenCalledWith('u', window.start, window.end)
  })

  test('leaves out records in an excluded category and its subcategories', async () => {
    const top = await getTopApps(
      'u',
      window,
      10,
      deps(
        [
          record('Firefox', 60, ['Work', 'Browsing']),
          record('Screensaver', 120, ['Idle']),
          record('Lock screen', 30, ['Idle', 'Locked']),
          record('Uncategorized app', 6),
        ],
        [category(['Idle'], true), category(['Work'])],
      ),
    )

    expect(top).toEqual({
      distinct_apps: 2,
      items: [
        { hours: 1, name: 'Firefox' },
        { hours: 0.1, name: 'Uncategorized app' },
      ],
      total_hours: 1.1,
    })
  })

  test('is empty without records', async () => {
    expect(await getTopApps('u', window, 3, deps([]))).toEqual({
      distinct_apps: 0,
      items: [],
      total_hours: 0,
    })
  })
})

test('overlapping devices do not inflate combined app hours', async () => {
  const a = record('Browser', 60, ['Work'])
  const b = { ...a, activity: 'Phone', device_name: 'phone', source: 'activitywatch' as const }
  const result = await getTopApps('u', window, 10, deps([a, b]))
  expect(result.total_hours).toBe(1)
})

test('adds native labels without merging identifiers, changing totals or renaming other sources', async () => {
  const d = deps([
    { ...record('first.package', 60), source: 'android_usage' },
    { ...record('second.package', 30), source: 'android_usage' },
    record('ActivityWatch title', 10),
    { ...record('unknown.package', 5), source: 'android_usage' },
  ])
  vi.mocked(d.getAndroidUsageAppLabels).mockResolvedValue(
    new Map([
      ['first.package', 'Same app label'],
      ['second.package', 'Same app label'],
    ]),
  )
  const top = await getTopApps('account', window, 10, d)
  expect(top).toEqual({
    distinct_apps: 4,
    items: [
      { name: 'first.package', display_name: 'Same app label', hours: 1 },
      { name: 'second.package', display_name: 'Same app label', hours: 0.5 },
      { name: 'ActivityWatch title', hours: 0.2 },
      { name: 'unknown.package', hours: 0.1 },
    ],
    total_hours: 1.8,
  })
  expect(d.getAndroidUsageAppLabels).toHaveBeenCalledWith('account', [
    'first.package',
    'second.package',
    'unknown.package',
  ])
})

test('looks up labels only for ranked native apps and skips lookup for other sources', async () => {
  const d = deps([record('Browser', 90), { ...record('native.package', 5), source: 'android_usage' }])
  await getTopApps('account', window, 1, d)
  expect(d.getAndroidUsageAppLabels).not.toHaveBeenCalled()
})
