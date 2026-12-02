// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { expect, it, vi } from 'vitest'

import { Usage } from './index'
const mocks = vi.hoisted(() => ({
  buckets: vi.fn().mockResolvedValue([
    {
      start: new Date('2026-01-01T00:00:00Z'),
      end: new Date('2026-01-02T00:00:00Z'),
      total_sec: 3600,
      categories: [],
    },
  ]),
  apps: vi.fn().mockResolvedValue({
    items: [
      { name: 'test.app', display_name: 'Test app', hours: 1 },
      { name: 'unknown.package', hours: 0.5 },
      { name: 'empty.package', display_name: '', hours: 0.1 },
    ],
    distinct_apps: 3,
    total_hours: 1.6,
  }),
  status: vi.fn().mockResolvedValue({
    data: {
      devices: [
        {
          device_id: 'test-device',
          sessions_total: 5,
          earliest: '2026-01-01T12:00:00Z',
          latest: '2026-01-01T13:00:00Z',
          last_received: '2026-01-01T13:01:00Z',
        },
      ],
    },
  }),
}))
vi.mock('../../state/api/productivity', () => ({
  fetchScreentimeBucketed: mocks.buckets,
  fetchTopApps: mocks.apps,
}))
vi.mock('../../state/auth', () => ({ auth: { value: { token: 'synthetic', user: 'synthetic-user' } } }))
vi.mock('axios', () => ({ default: { get: mocks.status } }))
it('renders persisted usage as a daily graph with coverage and timeline navigation', async () => {
  const root = document.createElement('div')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  try {
    await act(async () => {
      render(
        <QueryClientProvider client={client}>
          <Usage />
        </QueryClientProvider>,
        root,
      )
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    expect(root.querySelector('meter')?.value).toBe(3600)
    expect(root.textContent).toContain('5 sessions')
    expect(root.querySelector('.usage-app-row')?.textContent).toContain('Test app1.0 h')
    expect(root.querySelector('.usage-app-name')?.getAttribute('title')).toBe('test.app')
    expect(root.querySelectorAll('.usage-app-name')[1]?.textContent).toBe('unknown.package')
    expect(root.querySelectorAll('.usage-app-name')[2]?.textContent).toBe('empty.package')
    expect(root.querySelector('a[href="/timeline"]')).not.toBeNull()
    expect(root.textContent).not.toContain('ActivityWatch connected')
  } finally {
    act(() => render(null, root))
    client.clear()
  }
})
