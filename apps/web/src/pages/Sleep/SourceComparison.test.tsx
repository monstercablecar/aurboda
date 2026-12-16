// @vitest-environment jsdom
vi.mock('../../state/auth', () => ({ auth: { value: { user: 'synthetic', token: 'synthetic' } } }))
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, expect, test, vi } from 'vitest'

import { SleepSources } from '../DataSources/SleepSources'
import { SourceComparison } from './SourceComparison'
const api = vi.hoisted(() => ({ fetch: vi.fn(), save: vi.fn() }))
vi.mock('../../state/api/sleep-comparison', () => ({ fetchSleepComparison: api.fetch }))
vi.mock('../../state/api/settings', () => ({ updateUserSettings: api.save }))
const container = document.createElement('div')
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
afterEach(() => {
  act(() => render(null, container))
  client.clear()
  vi.clearAllMocks()
})
const data = {
  preferences: {
    source_order: [],
    excluded_sources: [],
    allow_unlisted_fallback: true,
    disagreement_minutes: 30,
  },
  sources: ['health_connect:com.fitbit.FitbitMobile'],
  observations: [
    {
      id: 'synthetic',
      source_key: 'health_connect:com.fitbit.FitbitMobile',
      activity_type: 'sleep',
      start_time: '2026-11-01T08:00:00Z',
      end_time: '2026-11-01T10:00:00Z',
      total_sleep_minutes: 60,
      time_in_bed_minutes: 120,
      awake_minutes: 30,
      unknown_minutes: 30,
      stages: [],
      included: true,
      reason: 'selected',
      meaningful_disagreement: false,
      conflicts_with: [],
    },
  ],
}
async function mount(component: preact.ComponentChildren) {
  api.fetch.mockResolvedValue(data)
  client.setQueryData(['sleepComparison', 'synthetic'], data)
  client.setQueryData(['sleepSourcePreferences', 'synthetic'], data)
  await act(async () => {
    render(<QueryClientProvider client={client}>{component}</QueryClientProvider>, container)
    await new Promise((r) => setTimeout(r, 30))
  })
}
test('shows source contribution, uncertainty and original correction link', async () => {
  await mount(<SourceComparison />)
  expect(container.textContent).toContain('Fitbit via Health Connect')
  expect(container.textContent).toContain('Unclassified intervals: 30 min')
  expect(container.querySelector('a[href="/detail/activity/synthetic"]')).not.toBeNull()
})
test('source preferences save through existing user settings', async () => {
  api.save.mockResolvedValue({ success: true })
  await mount(<SleepSources />)
  await act(async () => {
    const select = container.querySelector('select')!
    select.value = 'health_connect:com.fitbit.FitbitMobile'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await act(async () => {
    const button = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Save sleep preferences',
    )!
    button.click()
    await new Promise((r) => setTimeout(r, 10))
  })
  expect(api.save).toHaveBeenCalledWith({
    sleep_sources: expect.objectContaining({ source_order: ['health_connect:com.fitbit.FitbitMobile'] }),
  })
})
