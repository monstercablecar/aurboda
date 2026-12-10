// @vitest-environment jsdom
import type { Regimen, Substance } from '@aurboda/api-spec'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import type * as Api from '../../state/api'

import { LibraryView } from './LibraryView'

const mocks = vi.hoisted(() => ({
  query: { action: 'regimen', regimen: 'saved', view: 'library' },
  regimens: vi.fn(),
  substances: vi.fn(),
}))
vi.mock('preact-iso', () => ({ useLocation: () => ({ query: mocks.query, route: vi.fn() }) }))
vi.mock('../../state/auth', async () => {
  const { signal } = await import('@preact/signals')
  return { auth: signal({ user: 'synthetic', token: 'fixture-only' }) }
})
vi.mock('../../state/api', async () => ({
  ...(await vi.importActual<typeof Api>('../../state/api')),
  fetchRegimens: mocks.regimens,
  fetchSubstances: mocks.substances,
  fetchTreatmentTypes: async () => [],
  fetchQuestionnaires: async () => [],
  fetchContextTypes: async () => [],
}))
let container: HTMLDivElement
let client: QueryClient
beforeEach(() => {
  vi.clearAllMocks()
  container = document.createElement('div')
  document.body.append(container)
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
afterEach(() => {
  act(() => render(null, container))
  client.clear()
  container.remove()
})
const mount = () =>
  act(() =>
    render(
      <QueryClientProvider client={client}>
        <LibraryView notify={() => {}} />
      </QueryClientProvider>,
      container,
    ),
  )
const flush = async () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })

test('waits for saved regimen and substances before initializing the editable day selection', async () => {
  let resolveRegimens!: (value: Regimen[]) => void
  let resolveSubstances!: (value: Substance[]) => void
  mocks.regimens.mockReturnValue(
    new Promise<Regimen[]>((resolve) => {
      resolveRegimens = resolve
    }),
  )
  mocks.substances.mockReturnValue(
    new Promise<Substance[]>((resolve) => {
      resolveSubstances = resolve
    }),
  )
  mount()
  expect(container.querySelector('.treatments-form')).toBeNull()
  expect(container.textContent).toContain('Loading regimen')
  resolveRegimens([
    {
      id: 'saved',
      name: 'Saved weekdays',
      status: 'active',
      sort_order: 0,
      reminder: { enabled: false, minutes_before: [] },
      schedule: { type: 'weekdays', weekdays: [1, 3, 5] },
      items: [],
    } as unknown as Regimen,
  ])
  await flush()
  expect(container.querySelector('.treatments-form')).toBeNull()
  resolveSubstances([])
  await flush()
  expect(container.querySelector('h2')?.textContent).toBe('Substances')
  expect(container.querySelector('.form-heading h2')?.textContent).toBe('Edit regimen')
  expect(container.querySelector<HTMLInputElement>('input[required]')?.value).toBe('Saved weekdays')
  expect(
    [...container.querySelectorAll('.weekday-chips [aria-pressed="true"]')].map(
      (button) => button.textContent,
    ),
  ).toEqual(['Mon', 'Wed', 'Fri'])
})

test('does not open a new regimen when a saved regimen link no longer exists', async () => {
  mocks.regimens.mockResolvedValue([])
  mocks.substances.mockResolvedValue([])
  mount()
  await flush()
  expect(container.querySelector('.treatments-form')).toBeNull()
  expect(container.querySelector('[role="alert"]')?.textContent).toBe('This regimen could not be found.')
})
