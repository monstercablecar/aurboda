// @vitest-environment jsdom
import type { Regimen, Substance } from '@aurboda/api-spec'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { RegimenForm } from './RegimenForm'

const api = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn() }))
vi.mock('../../state/api', () => ({
  createRegimen: api.create,
  updateRegimen: api.update,
  pharmacologyErrorMessage: (error: Error) => error.message,
}))
const substance = {
  id: 'substance-1',
  display_name: 'Example item',
  status: 'active',
  default_dose: 10,
  dose_unit: 'mg',
} as Substance
const existing = (schedule: Regimen['schedule'] = { type: 'daily' }): Regimen => ({
  id: 'regimen-1',
  name: 'Morning',
  status: 'active',
  schedule,
  sort_order: 0,
  reminder: { enabled: false, minutes_before: [] },
  items: [
    {
      id: 'item-1',
      regimen_id: 'regimen-1',
      substance_id: substance.id,
      substance,
      dose: 10,
      dose_unit: 'mg',
      paused: false,
      sort_order: 0,
    },
  ],
  version: 1,
  created_at: '2026-12-01T12:00:00Z',
  updated_at: '2026-12-01T12:00:00Z',
})
let container: HTMLDivElement
let client: QueryClient
beforeEach(() => {
  vi.clearAllMocks()
  api.create.mockResolvedValue({})
  api.update.mockResolvedValue({})
  container = document.createElement('div')
  document.body.append(container)
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
})
afterEach(() => {
  act(() => render(null, container))
  client.clear()
  container.remove()
})
const mount = (regimen?: Regimen) =>
  act(() =>
    render(
      <QueryClientProvider client={client}>
        <RegimenForm regimen={regimen} substances={[substance]} onCancel={() => {}} onSaved={() => {}} />
      </QueryClientProvider>,
      container,
    ),
  )
const editor = (index = 0) => container.querySelectorAll<HTMLElement>('.schedule-editor')[index]
const click = (label: string, scope: ParentNode = container) => {
  const button = [...scope.querySelectorAll('button')].find((entry) => entry.textContent === label)
  if (!button) throw new Error(`Missing button: ${label}`)
  act(() => button.click())
}
const change = (element: HTMLInputElement | HTMLSelectElement, value: string) =>
  act(() => {
    element.value = value
    element.dispatchEvent(
      new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    )
  })
const selected = (index = 0) =>
  [...editor(index).querySelectorAll('.weekday-chips [aria-pressed="true"]')].map(
    (entry) => entry.textContent,
  )
const submit = async () => {
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

describe('regimen day selection', () => {
  test('shows all seven days on a new regimen and creates a weekday-only plan', async () => {
    mount()
    expect(selected()).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    change(container.querySelector<HTMLInputElement>('input[required]')!, 'Weekday morning')
    change(container.querySelector<HTMLSelectElement>('.builder-item select')!, substance.id)
    change(container.querySelector<HTMLInputElement>('input[type="time"]')!, '08:00')
    click('Weekdays only', editor())
    expect(selected()).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
    await submit()
    expect(api.create).toHaveBeenCalledOnce()
    expect(api.create.mock.calls[0][0].schedule).toEqual({ type: 'weekdays', weekdays: [1, 2, 3, 4, 5] })
    expect(api.create.mock.calls[0][0].items[0].schedule_override).toBeNull()
  })
  test('saves alternating days starting on the selected date', async () => {
    mount(existing())
    click('Every other day', editor())
    change(editor().querySelector<HTMLInputElement>('input[type="date"]')!, '2026-12-19')
    await submit()
    expect(api.update.mock.calls[0][1].schedule).toEqual({
      type: 'every_n_days',
      interval_days: 2,
      anchor_date: '2026-12-19',
    })
  })
  test('individual day toggles change a daily regimen into a custom schedule', async () => {
    mount(existing())
    for (const day of ['Tue', 'Thu', 'Sat', 'Sun']) click(day, editor())
    await submit()
    expect(api.update.mock.calls[0]).toEqual([
      'regimen-1',
      expect.objectContaining({ schedule: { type: 'weekdays', weekdays: [1, 3, 5] } }),
    ])
  })
  test('restores saved days and bounds and can switch to weekends or every day', async () => {
    mount(
      existing({ type: 'weekdays', weekdays: [1, 3, 5], start_date: '2026-12-01', end_date: '2027-01-01' }),
    )
    expect(selected()).toEqual(['Mon', 'Wed', 'Fri'])
    click('Weekends only', editor())
    expect(selected()).toEqual(['Sat', 'Sun'])
    await submit()
    expect(api.update.mock.calls[0][1].schedule).toEqual({
      type: 'weekdays',
      weekdays: [6, 7],
      start_date: '2026-12-01',
      end_date: '2027-01-01',
    })
    click('Every day', editor())
    await submit()
    expect(api.update.mock.calls[1][1].schedule).toEqual({
      type: 'daily',
      start_date: '2026-12-01',
      end_date: '2027-01-01',
    })
  })
  test('requires at least one day and retains the draft after validation fails', async () => {
    mount(existing())
    for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) click(day, editor())
    await submit()
    expect(api.update).not.toHaveBeenCalled()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Choose at least one day')
    click('Sun', editor())
    await submit()
    expect(api.update.mock.calls[0][1].schedule).toEqual({ type: 'weekdays', weekdays: [7] })
  })
  test('saves item-specific days alongside a daily item and restores the override when editing', async () => {
    const regimen = existing()
    regimen.items[0].start_date = '2026-12-01'
    regimen.items[0].end_date = '2027-01-01'
    regimen.items.push({
      ...regimen.items[0],
      id: 'item-2',
      dose: 5,
      scheduled_local_time: '12:30',
      schedule_override: { type: 'weekdays', weekdays: [6, 7] },
    })
    mount(regimen)
    expect(selected(1)).toEqual(['Sat', 'Sun'])
    click('Weekdays only', editor(1))
    await submit()
    const items = api.update.mock.calls[0][1].items
    expect(items[0]).toMatchObject({
      id: 'item-1',
      dose: 10,
      schedule_override: null,
      start_date: '2026-12-01',
      end_date: '2027-01-01',
    })
    expect(items[1]).toMatchObject({
      id: 'item-2',
      dose: 5,
      scheduled_local_time: '12:30',
      schedule_override: { type: 'weekdays', weekdays: [1, 2, 3, 4, 5] },
    })
    const toggle = container
      .querySelectorAll<HTMLInputElement>('.builder-item')[1]
      .querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[1]
    act(() => toggle.click())
    await submit()
    expect(api.update.mock.calls[1][1].items[1].schedule_override).toBeNull()
  })
  test('keeps other recurrence rules unchanged and reveals days when changing back to daily', async () => {
    mount(existing({ type: 'every_n_days', interval_days: 3, anchor_date: '2026-12-01' }))
    expect(container.querySelector('.weekday-chips')).toBeNull()
    await submit()
    expect(api.update.mock.calls[0][1].schedule).toEqual({
      type: 'every_n_days',
      interval_days: 3,
      anchor_date: '2026-12-01',
    })
    change(editor().querySelector('select')!, 'daily')
    expect(selected()).toHaveLength(7)
    click('Sat', editor())
    await submit()
    expect(api.update.mock.calls[1][1].schedule).toEqual({ type: 'weekdays', weekdays: [1, 2, 3, 4, 5, 7] })
  })
})
