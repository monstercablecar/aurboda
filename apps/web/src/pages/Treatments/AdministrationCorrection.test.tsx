// @vitest-environment jsdom
import type { AdministrationEvent } from '@aurboda/api-spec'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { AdministrationCorrectionButton } from './AdministrationCorrection'
import { isoToLocalDateTime } from './model'

const api = vi.hoisted(() => ({
  correctRegimenConfirmation: vi.fn().mockResolvedValue([]),
  fetchRegimenConfirmation: vi.fn(),
  updateAdministration: vi.fn().mockResolvedValue({}),
}))
vi.mock('../../state/api', () => ({ ...api, pharmacologyErrorMessage: (error: Error) => error.message }))

const first: AdministrationEvent = {
  administered_at: '2026-11-09T22:00:17.000Z',
  created_at: '2026-11-09T22:01:00.000Z',
  dose: 10,
  dose_unit: 'mg',
  id: 'first',
  idempotency_key: 'confirmation:first',
  side_effects: [],
  source: 'regimen_confirmation',
  status: 'taken',
  substance_id: 'a',
  timezone: 'UTC',
  updated_at: '2026-11-09T22:01:00.000Z',
}
const second = { ...first, id: 'second', dose: 20, substance_id: 'b' }
const names = new Map([
  ['a', 'First medicine'],
  ['b', 'Second medicine'],
])
const notify = vi.fn()
const refresh = vi.fn().mockResolvedValue(undefined)
let container: HTMLDivElement
let client: QueryClient

beforeEach(() => {
  vi.clearAllMocks()
  api.fetchRegimenConfirmation.mockResolvedValue([first, second])
  container = document.createElement('div')
  document.body.append(container)
  client = new QueryClient()
})

afterEach(() => {
  act(() => render(null, container))
  client.clear()
  container.remove()
})

const button = (text: string): HTMLButtonElement => {
  const found = [...container.querySelectorAll('button')].find(
    (element) => element.textContent?.trim() === text,
  )
  if (!found) throw new Error(`Missing button: ${text}`)
  return found
}
const field = <T extends HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(label: string): T => {
  const found = [...container.querySelectorAll('label')]
    .find((element) => element.querySelector('span')?.textContent === label)
    ?.querySelector<T>('input, select, textarea')
  if (!found) throw new Error(`Missing field: ${label}`)
  return found
}
const setValue = (element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) =>
  act(() => {
    element.value = value
    element.dispatchEvent(
      new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    )
  })

const openCorrection = (administration = first) => {
  act(() =>
    render(
      <QueryClientProvider client={client}>
        <AdministrationCorrectionButton
          administration={administration}
          notify={notify}
          onRefresh={refresh}
          substanceNames={names}
        />
      </QueryClientProvider>,
      container,
    ),
  )
  act(() => button('Correct').click())
}

test('saves a regimen time for entries recorded together without a reason', async () => {
  openCorrection()
  await vi.waitFor(() => expect(button('Whole regimen').getAttribute('aria-pressed')).toBe('true'))
  expect(container.textContent).toContain('2 entries recorded together: First medicine, Second medicine')
  expect(button('Save correction').disabled).toBe(true)
  const target = '2026-11-08T15:30:00.000Z'
  setValue(field('Actual time for all entries'), isoToLocalDateTime(target))
  act(() => button('Save correction').click())
  await vi.waitFor(() =>
    expect(api.correctRegimenConfirmation).toHaveBeenCalledWith('first', { administered_at: target }),
  )
  expect(api.updateAdministration).not.toHaveBeenCalled()
  await vi.waitFor(() => expect(notify).toHaveBeenCalledWith('Regimen corrected.'))
  expect(refresh).toHaveBeenCalledOnce()
})

test('switches to an individual item and keeps its time when only the dose changes', async () => {
  openCorrection()
  await vi.waitFor(() => expect(button('Individual item')).toBeTruthy())
  act(() => button('Individual item').click())
  setValue(field('Administration'), 'second')
  expect(field('Dose').value).toBe('20')
  setValue(field('Dose'), '25')
  setValue(field('Reason for correction (optional)'), '  Typo  ')
  act(() => button('Save correction').click())
  await vi.waitFor(() =>
    expect(api.updateAdministration).toHaveBeenCalledWith('second', { correction_reason: 'Typo', dose: 25 }),
  )
})

test('clears the whole mistaken regimen with one correction', async () => {
  openCorrection()
  await vi.waitFor(() => expect(button('Whole regimen')).toBeTruthy())
  setValue(field('Correction'), 'mistake')
  act(() => button('Mark as logged by mistake').click())
  await vi.waitFor(() =>
    expect(api.correctRegimenConfirmation).toHaveBeenCalledWith('first', { status: 'entered_in_error' }),
  )
})

test('opens PRN corrections directly as individual edits with an optional reason', async () => {
  openCorrection({ ...first, source: 'prn' })
  expect(container.textContent).not.toContain('Whole regimen')
  expect(api.fetchRegimenConfirmation).not.toHaveBeenCalled()
  setValue(field('Route'), 'oral')
  act(() => button('Save correction').click())
  await vi.waitFor(() => expect(api.updateAdministration).toHaveBeenCalledWith('first', { route: 'oral' }))
})

test('requires a time choice when items in the confirmation already have different times', async () => {
  api.fetchRegimenConfirmation.mockResolvedValue([
    first,
    { ...second, administered_at: '2026-11-10T09:30:00.000Z' },
  ])
  openCorrection()
  await vi.waitFor(() => expect(button('Whole regimen')).toBeTruthy())
  expect(field('Actual time for all entries').value).toBe('')
  expect(container.textContent).toContain('These entries have different times')
  setValue(field('Reason for correction (optional)'), 'Time adjustment')
  expect(button('Save correction').disabled).toBe(true)
  act(() => button('Save correction').click())
  expect(api.correctRegimenConfirmation).not.toHaveBeenCalled()
  const target = '2026-11-09T22:00:00.000Z'
  setValue(field('Actual time for all entries'), isoToLocalDateTime(target))
  act(() => button('Save correction').click())
  await vi.waitFor(() =>
    expect(api.correctRegimenConfirmation).toHaveBeenCalledWith('first', {
      administered_at: target,
      correction_reason: 'Time adjustment',
    }),
  )
})

test('does not offer to overwrite sibling times when the confirmation refreshes in an open dialog', async () => {
  openCorrection()
  await vi.waitFor(() => expect(button('Whole regimen')).toBeTruthy())
  expect(field('Actual time for all entries').value).toBe(isoToLocalDateTime(first.administered_at))

  act(() => {
    client.setQueryData(
      ['pharmacology', 'regimen-confirmation', first.id],
      [first, { ...second, administered_at: '2026-11-10T09:30:00.000Z' }],
    )
  })
  await vi.waitFor(() => expect(field('Actual time for all entries').value).toBe(''))
  expect(button('Save correction').disabled).toBe(true)
  expect(api.correctRegimenConfirmation).not.toHaveBeenCalled()
})

test('a route correction does not resend an untouched dose changed on another device', async () => {
  openCorrection()
  await vi.waitFor(() => expect(button('Individual item')).toBeTruthy())
  act(() => button('Individual item').click())
  setValue(field('Administration'), 'second')
  expect(field('Dose').value).toBe('20')
  setValue(field('Route'), 'oral')

  act(() => {
    client.setQueryData(['pharmacology', 'regimen-confirmation', first.id], [first, { ...second, dose: 30 }])
  })
  await vi.waitFor(() => expect(field('Dose').value).toBe('30'))
  expect(field('Route').value).toBe('oral')
  act(() => button('Save correction').click())
  await vi.waitFor(() => expect(api.updateAdministration).toHaveBeenCalledWith('second', { route: 'oral' }))
})
