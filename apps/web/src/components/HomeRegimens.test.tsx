// @vitest-environment jsdom
import type { TodayResponse } from '@aurboda/api-spec'

import { signal } from '@preact/signals'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { auth } from '../state/auth'
import { HomeRegimens } from './HomeRegimens'

const api = vi.hoisted(() => ({
  confirmRegimen: vi.fn(),
  fetchPharmacologyToday: vi.fn(),
  fetchUserSettings: vi.fn(),
  pharmacologyErrorMessage: (error: Error) => error.message,
}))
vi.mock('../state/api', () => api)
vi.mock('../state/auth', () => ({ auth: signal({ token: 'test', user: 'test' }) }))
vi.mock('../state/api/family-photos', () => ({ useFamilyAccess: () => ({ data: { allowed: false } }) }))

type Today = TodayResponse['data']
type Due = Today['due_regimens'][number]
const due = (id = 'morning', changes: Partial<Due> = {}): Due => ({
  regimen: {
    id,
    created_at: '2026-11-01T10:00:00Z',
    name: id === 'morning' ? 'Morning supplements' : id,
    items: [
      { id: 'one', paused: false },
      { id: 'two', paused: false },
    ],
  } as Due['regimen'],
  state: 'pending',
  confirmed_item_ids: [],
  incomplete_item_ids: [],
  ...changes,
})
let root: HTMLDivElement
let client: QueryClient
let today: Today
let yesterday: Today
const flush = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 25))
  })
}
const mount = async () => {
  await act(async () =>
    render(
      <QueryClientProvider client={client}>
        <HomeRegimens />
      </QueryClientProvider>,
      root,
    ),
  )
  await flush()
  await flush()
}
beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  vi.setSystemTime(new Date('2026-11-25T12:00:00Z'))
  auth.value = { token: 'test', user: 'test' }
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 300_000 } } })
  root = document.createElement('div')
  document.body.append(root)
  today = {
    date: '2026-11-25',
    timezone: 'UTC',
    due_regimens: [due()],
    assessment_completion: [],
    upcoming_treatments: [],
    recent_administrations: [],
    incomplete_items: [],
  }
  api.fetchUserSettings.mockResolvedValue({ hidden_pages: [] })
  yesterday = { ...today, date: '2026-11-24', due_regimens: [] }
  api.fetchPharmacologyToday.mockImplementation(async ({ date }) =>
    date === yesterday.date ? yesterday : today,
  )
})
afterEach(() => {
  act(() => render(null, root))
  client.clear()
  root.remove()
  vi.useRealTimers()
})

it('links each Review to the existing dated regimen confirmation screen', async () => {
  await mount()
  expect(root.textContent).toContain('Morning supplements')
  const link = root.querySelector('a[aria-label="Review Morning supplements"]')
  expect(link?.textContent).toBe('Review')
  expect(link?.getAttribute('href')).toBe(
    '/treatments?view=today&action=confirm&regimen=morning&date=2026-11-25',
  )
  expect(api.fetchPharmacologyToday).toHaveBeenCalledWith({ date: '2026-11-25', timezone: 'UTC' })
  expect(client.getQueryData(['pharmacology', 'today', '2026-11-25', 'UTC'])).toEqual(today)
})

it.each(['confirmed', 'skipped', 'unknown', 'partial'] as const)(
  'labels fully recorded %s outcomes Recorded, without implying Taken',
  async (state) => {
    today.due_regimens = [due('Completed', { state, confirmed_item_ids: ['one', 'two'] })]
    await mount()
    expect(root.textContent).toContain('Recorded')
    expect(root.textContent).not.toContain('Taken')
    expect(root.querySelector('a[aria-label^="Review"]')).toBeNull()
  },
)

it('allows partially recorded regimens to be reviewed and leaves paused ones unavailable', async () => {
  const paused = due('Paused stack')
  paused.regimen.items = paused.regimen.items.map((item) => ({ ...item, paused: true }))
  today.due_regimens = [due('Partial', { state: 'partial', confirmed_item_ids: ['one'] }), paused]
  await mount()
  expect(root.querySelectorAll('a[aria-label^="Review"]')).toHaveLength(1)
  expect(root.querySelector('a[aria-label="Review Partial"]')).not.toBeNull()
  expect(root.textContent).toContain('Paused')
})

it('hides the box and does not fetch when Treatments is hidden', async () => {
  client.setQueryData(['userSettings'], { hidden_pages: ['/treatments'] })
  api.fetchUserSettings.mockResolvedValue({ hidden_pages: ['/treatments'] })
  await mount()
  expect(root.textContent).toBe('')
  expect(api.fetchPharmacologyToday).not.toHaveBeenCalled()
})

it.each([true, false])(
  'waits for deferred settings before fetching or showing regimens (hidden=%s)',
  async (hidden) => {
    let resolveSettings!: (settings: { hidden_pages: string[] }) => void
    api.fetchUserSettings.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSettings = resolve
        }),
    )
    await mount()
    expect(root.textContent).toBe('')
    expect(api.fetchPharmacologyToday).not.toHaveBeenCalled()
    await act(async () => resolveSettings({ hidden_pages: hidden ? ['/treatments'] : [] }))
    await flush()
    await flush()
    if (hidden) {
      expect(root.textContent).toBe('')
      expect(api.fetchPharmacologyToday).not.toHaveBeenCalled()
    } else {
      expect(root.textContent).toContain('Morning supplements')
      expect(api.fetchPharmacologyToday).toHaveBeenCalledTimes(2)
      expect(api.fetchPharmacologyToday).toHaveBeenCalledWith({ date: '2026-11-24', timezone: 'UTC' })
    }
  },
)

it('does not fetch or show private regimens while logged out', async () => {
  auth.value = { token: '', user: '' }
  await mount()
  expect(root.textContent).toBe('')
  expect(api.fetchPharmacologyToday).not.toHaveBeenCalled()
})

it('shows loading, an actionable failure, and the empty state after retry', async () => {
  let reject: ((error: Error) => void) | undefined
  api.fetchPharmacologyToday.mockImplementation(async ({ date }) => {
    if (date === yesterday.date) return yesterday
    if (reject) return today
    return new Promise((_resolve, rejectPlan) => {
      reject = rejectPlan
    })
  })
  await mount()
  expect(root.textContent).toContain('Loading regimens…')
  await act(async () => reject?.(new Error('offline')))
  await flush()
  expect(root.querySelector('[role="alert"]')?.textContent).toContain('Regimens could not load.')
  today.due_regimens = []
  await act(async () => root.querySelector<HTMLButtonElement>('button')?.click())
  await flush()
  expect(root.textContent).toContain('No regimens scheduled today.')
})

it('refreshes every minute and switches the plan and Review link after midnight', async () => {
  vi.setSystemTime(new Date('2026-11-25T23:59:30Z'))
  await mount()
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000)
  })
  await flush()
  expect(api.fetchPharmacologyToday).toHaveBeenCalledWith({ date: '2026-11-26', timezone: 'UTC' })
  expect(root.querySelector('a[aria-label^="Review"]')?.getAttribute('href')).toContain('date=2026-11-26')
  const count = api.fetchPharmacologyToday.mock.calls.length
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000)
  })
  await flush()
  expect(api.fetchPharmacologyToday.mock.calls.length).toBeGreaterThan(count)
})

it('updates the date immediately when returning to the window after midnight', async () => {
  await mount()
  vi.setSystemTime(new Date('2026-11-26T08:00:00Z'))
  await act(async () => {
    window.dispatchEvent(new Event('focus'))
  })
  await flush()
  expect(api.fetchPharmacologyToday).toHaveBeenCalledWith({ date: '2026-11-26', timezone: 'UTC' })
})

it('shows yesterday’s unrecorded stack even if nothing is scheduled today, then expires on rollover', async () => {
  today.due_regimens = []
  yesterday.due_regimens = [
    due('Morning', { incomplete_item_ids: ['one', 'two'] }),
    due('Already skipped', { state: 'skipped', confirmed_item_ids: ['one', 'two'] }),
  ]
  vi.setSystemTime(new Date('2026-11-25T23:59:30Z'))
  await mount()
  const banner = root.querySelector('.yesterday-regimen')
  expect(banner?.textContent).toContain('Did you take this yesterday?')
  expect(banner?.querySelector('a')?.getAttribute('href')).toBe(
    '/treatments?view=today&action=confirm-yesterday&regimen=Morning&date=2026-11-24',
  )
  expect(root.querySelectorAll('.yesterday-regimen')).toHaveLength(1)
  expect(api.confirmRegimen).not.toHaveBeenCalled()

  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000)
  })
  await flush()
  expect(root.querySelector('.yesterday-regimen')).toBeNull()
  expect(api.confirmRegimen).not.toHaveBeenCalled()
})

it('marks only yesterday’s still-unrecorded items missed and clears the banner after saving', async () => {
  yesterday.due_regimens = [due('Morning', { incomplete_item_ids: ['one', 'two'] })]
  await mount()
  // Another device records the first item while the prompt is visible.
  yesterday = {
    ...yesterday,
    due_regimens: [due('Morning', { incomplete_item_ids: ['two'], confirmed_item_ids: ['one'] })],
  }
  api.confirmRegimen.mockImplementationOnce(async () => {
    yesterday = {
      ...yesterday,
      due_regimens: [due('Morning', { state: 'partial', confirmed_item_ids: ['one', 'two'] })],
    }
    return []
  })
  await act(async () => root.querySelector<HTMLButtonElement>('.yesterday-regimen button')?.click())
  await flush()
  expect(api.confirmRegimen).toHaveBeenCalledTimes(1)
  expect(api.confirmRegimen).toHaveBeenCalledWith(
    'Morning',
    expect.objectContaining({
      administered_at: '2026-11-24T12:00:00.000Z',
      occurrence_date: '2026-11-24',
      items: [{ item_id: 'two', side_effects: [], status: 'skipped' }],
    }),
  )
  expect(root.querySelector('.yesterday-regimen')).toBeNull()
})

it('keeps a failed Missed action available for retry with the same request key', async () => {
  yesterday.due_regimens = [due('Morning', { incomplete_item_ids: ['one', 'two'] })]
  api.confirmRegimen.mockRejectedValueOnce(new Error('Offline')).mockRejectedValueOnce(new Error('Offline'))
  await mount()
  const missed = () => root.querySelector<HTMLButtonElement>('.yesterday-regimen button')
  await act(async () => missed()?.click())
  await flush()
  expect(root.querySelector('[role="alert"]')?.textContent).toContain('Could not mark as missed.')
  expect(missed()?.disabled).toBe(false)

  await act(async () => missed()?.click())
  await flush()
  expect(api.confirmRegimen).toHaveBeenCalledTimes(2)
  expect(api.confirmRegimen.mock.calls[0][1].idempotency_key).toBe(
    api.confirmRegimen.mock.calls[1][1].idempotency_key,
  )
})

it('uses the creation date unless the regimen was explicitly backdated', async () => {
  const newRegimen = due('New regimen', { incomplete_item_ids: ['one'] })
  newRegimen.regimen.created_at = '2026-11-25T11:00:00Z'
  const backdated = due('Backdated regimen', { incomplete_item_ids: ['one'] })
  backdated.regimen.created_at = newRegimen.regimen.created_at
  backdated.regimen.start_date = '2026-11-24'
  yesterday.due_regimens = [newRegimen, backdated]
  await mount()
  expect(root.querySelectorAll('.yesterday-regimen')).toHaveLength(1)
  expect(root.querySelector('.yesterday-regimen')?.textContent).toContain('Backdated regimen')
})

it('marks an interval missed at noon on the regimen’s day when no scheduled instant exists', async () => {
  const entry = due('Tokyo interval', { incomplete_item_ids: ['one'] })
  entry.regimen.reminder = { enabled: false, minutes_before: [], timezone: 'Asia/Tokyo' }
  entry.regimen.items[0].scheduled_local_time = '22:00'
  yesterday.due_regimens = [entry]
  api.confirmRegimen.mockResolvedValueOnce([])
  await mount()
  await act(async () => root.querySelector<HTMLButtonElement>('.yesterday-regimen button')?.click())
  await flush()
  expect(api.confirmRegimen).toHaveBeenCalledWith(
    'Tokyo interval',
    expect.objectContaining({ administered_at: '2026-11-24T03:00:00.000Z', scheduled_at: undefined }),
  )
})

it('removes yesterday’s prompt when a schedule edit takes that day off, even if today is due', async () => {
  yesterday.due_regimens = [due('Alternating', { incomplete_item_ids: ['one'] })]
  await mount()
  expect(root.querySelector('.yesterday-regimen')?.textContent).toContain('Alternating')
  yesterday = { ...yesterday, due_regimens: [] }
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['pharmacology'] })
  })
  await flush()
  expect(root.querySelector('.yesterday-regimen')).toBeNull()
  expect(api.confirmRegimen).not.toHaveBeenCalled()
})
