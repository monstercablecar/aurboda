// @vitest-environment jsdom
import type { Regimen, Substance } from '@aurboda/api-spec'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { RegimenForm } from './RegimenForm'

const api = vi.hoisted(() => ({
  createRegimen: vi.fn().mockResolvedValue({}),
  updateRegimen: vi.fn().mockResolvedValue({}),
}))
vi.mock('../../state/api', () => ({ ...api, pharmacologyErrorMessage: (e: Error) => e.message }))
let container: HTMLDivElement
let client: QueryClient
beforeEach(() => {
  vi.clearAllMocks()
  container = document.createElement('div')
  document.body.append(container)
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
})
afterEach(() => {
  act(() => render(null, container))
  client.clear()
  container.remove()
})
const substance = {
  id: 'substance',
  display_name: 'Example',
  status: 'active',
  default_dose: 10,
  dose_unit: 'mg',
} as Substance
const mount = (regimen?: Regimen) =>
  act(() =>
    render(
      <QueryClientProvider client={client}>
        <RegimenForm substances={[substance]} regimen={regimen} onCancel={() => {}} onSaved={() => {}} />
      </QueryClientProvider>,
      container,
    ),
  )
const input = (label: string, value: string) =>
  act(() => {
    const field = [...container.querySelectorAll('label')]
      .find((node) => node.textContent?.includes(label))
      ?.querySelector('input')!
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
const submit = async () =>
  act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await new Promise((r) => setTimeout(r, 0))
  })
const complete = () => {
  input('Name', 'Morning')
  input('Approximate regimen time', '08:00')
  act(() => {
    const select = [...container.querySelectorAll('select')].find((s) => s.innerHTML.includes('Choose…'))!
    select.value = 'substance'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}
test('new regimen submits the approximate time and both default reminder offsets', async () => {
  mount()
  complete()
  await submit()
  expect(api.createRegimen).toHaveBeenCalledWith(
    expect.objectContaining({
      reminder: expect.objectContaining({
        enabled: true,
        minutes_before: [10],
        minutes_after: [10],
        scheduled_local_time: '08:00',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    }),
  )
  expect(container.textContent).not.toContain('future notification')
})
test('edits preserve explicit disabled reminders and empty follow-up offsets', async () => {
  mount({
    id: 'regimen',
    version: 1,
    created_at: '2026-11-29T00:00:00Z',
    updated_at: '2026-11-29T00:00:00Z',
    name: 'Morning',
    status: 'active',
    schedule: { type: 'daily' },
    sort_order: 0,
    reminder: {
      enabled: false,
      minutes_before: [5],
      minutes_after: [],
      scheduled_local_time: '09:00',
      timezone: 'America/Denver',
    },
    items: [
      {
        id: 'item',
        regimen_id: 'regimen',
        substance_id: 'substance',
        dose: 10,
        dose_unit: 'mg',
        paused: false,
        sort_order: 0,
        substance: { id: 'substance', display_name: 'Example', analysis_key: 'example', status: 'active' },
      },
    ],
  } as Regimen)
  await submit()
  expect(api.updateRegimen).toHaveBeenCalledWith(
    'regimen',
    expect.objectContaining({
      reminder: expect.objectContaining({
        enabled: false,
        minutes_before: [5],
        minutes_after: [],
        scheduled_local_time: '09:00',
        timezone: 'America/Denver',
      }),
    }),
  )
})
test('invalid minute offsets show an error without saving', async () => {
  mount()
  complete()
  input('Minutes after', '1.5, -10')
  await submit()
  expect(api.createRegimen).not.toHaveBeenCalled()
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('whole numbers')
})
