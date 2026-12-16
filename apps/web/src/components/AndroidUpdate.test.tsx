// @vitest-environment jsdom
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, expect, test, vi } from 'vitest'

import { auth } from '../state/auth'
import { AndroidUpdate } from './AndroidUpdate'

vi.mock('../config', () => ({ API_URL: '/api' }))
vi.mock('../state/auth', () => ({ auth: { value: {} } }))
const container = document.createElement('div')
afterEach(() => {
  act(() => render(null, container))
  auth.value = {}
  vi.unstubAllGlobals()
})

test('does not query the channel for a member', async () => {
  auth.value = { user: 'member', token: 'fixture' }
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  await act(async () => render(<AndroidUpdate />, container))
  expect(request).not.toHaveBeenCalled()
  expect(container.textContent).toBe('')
})

test.each([true, false])('admin download requires a configured channel (%s)', async (available) => {
  auth.value = { user: 'admin', token: 'fixture', is_admin: true }
  const request = vi.fn().mockResolvedValue({ ok: available, json: async () => ({ versionCode: 42 }) })
  vi.stubGlobal('fetch', request)
  await act(async () => render(<AndroidUpdate />, container))
  expect(request).toHaveBeenCalledWith(
    '/api/admin/android-updates/version.json',
    expect.objectContaining({
      headers: { Authorization: 'Bearer fixture' },
      redirect: 'error',
      cache: 'no-store',
    }),
  )
  await vi.waitFor(() => expect(container.textContent?.includes('Download Android app')).toBe(available))
})
