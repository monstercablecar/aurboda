// @vitest-environment jsdom
import type { JournalEntry } from '@aurboda/api-spec'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from 'preact'
import { LocationProvider } from 'preact-iso'
import { act } from 'preact/test-utils'
import { expect, test, vi } from 'vitest'

import { journalApi } from '../../state/api/journal'
import { auth } from '../../state/auth'
import { blankEntry } from './drafts'
import { Journal } from './index'

vi.mock('../../state/auth', async () => {
  const { signal } = await import('@preact/signals')
  return { auth: signal({ user: 'synthetic-journal-owner', token: 'synthetic-journal-token' }) }
})
vi.mock('../../state/api/journal', () => ({
  journalApi: {
    areas: vi.fn().mockResolvedValue([]),
    attachments: vi.fn().mockResolvedValue([]),
    catalog: vi.fn().mockResolvedValue([]),
    entries: vi.fn(),
    neighbors: vi.fn().mockResolvedValue({ previous: null, next: null }),
    tags: vi.fn().mockResolvedValue([]),
    templates: vi.fn().mockResolvedValue([]),
  },
}))
vi.mock('./JournalWeather', () => ({ JournalWeather: () => null }))
vi.mock('./RelatedRecords', () => ({ RelatedRecords: () => null }))

test('shows the server match count and opens the existing Timeline from a saved entry', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  const client = new QueryClient()
  const at = '2026-12-04T17:30:00Z'
  const entry: JournalEntry = {
    ...blankEntry(),
    id: '00000000-0000-4000-8000-000000000001',
    title: 'A reflection',
    occurred_at: at,
    created_at: at,
    updated_at: at,
    deleted_at: null,
  }
  vi.mocked(journalApi.entries).mockResolvedValue({ data: [entry], total: 31 })
  const previousAuth = auth.value
  auth.value = { token: 'synthetic-journal-token', user: 'synthetic-journal-owner' }
  window.history.replaceState({}, '', '/journal?area=general')
  try {
    await act(async () => {
      render(
        <QueryClientProvider client={client}>
          <LocationProvider>
            <Journal />
          </LocationProvider>
        </QueryClientProvider>,
        container,
      )
    })
    await vi.waitFor(() => expect(container.textContent).toContain('31 matching entries'))
    expect(container.textContent?.match(/31 matching entries/g)).toHaveLength(1)
    const open = container.querySelector<HTMLButtonElement>('.journal-entry-open')
    expect(open).not.toBeNull()
    await act(async () => open?.click())
    const href = container.querySelector('nav[aria-label="Journal entry navigation"] a')?.getAttribute('href')
    expect(href?.split('#')[0]).toBe('/timeline')
    const parameters = new URLSearchParams(href?.split('#')[1])
    expect(parameters.get('from')).toBe('2026-12-04T05:30:00.000Z')
    expect(parameters.get('to')).toBe('2026-12-05T05:30:00.000Z')
  } finally {
    await act(async () => render(null, container))
    client.clear()
    container.remove()
    auth.value = previousAuth
  }
})
