import axios from 'axios'
// @vitest-environment jsdom
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { auth } from '../state/auth'
import { ConnectedApps } from './ConnectedApps'

vi.hoisted(() => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
})

let container: HTMLDivElement
beforeEach(() => {
  vi.spyOn(axios, 'get')
  vi.spyOn(axios, 'delete')
  container = document.createElement('div')
  document.body.append(container)
})
afterEach(() => {
  act(() => render(null, container))
  container.remove()
  auth.value = {}
  vi.clearAllMocks()
})
const grant = {
  id: '00000000-0000-4000-8000-000000000001',
  client_id: 'client-one',
  client_name: 'Synthetic companion',
  created_at: '2026-11-24T00:00:00Z',
  revoked_at: null,
}
test('shows self-reported identity and private Journal access, and revokes with the owning bearer', async () => {
  auth.value = { user: 'alice', token: 'alice-token' }
  vi.mocked(axios.get).mockResolvedValue({ data: { data: [grant] } })
  vi.mocked(axios.delete).mockResolvedValue({ data: { success: true } })
  await act(async () => render(<ConnectedApps />, container))
  await vi.waitFor(() => expect(container.textContent).toContain('Synthetic companion'))
  expect(container.textContent).toContain('including Journal entries')
  await act(async () => container.querySelector('button')!.click())
  expect(container.textContent).toContain('Revoked')
  expect(axios.delete).toHaveBeenCalledWith(expect.stringContaining(grant.id), {
    headers: { Authorization: 'Bearer alice-token' },
  })
})
test('a delayed previous-account response cannot display another account connection', async () => {
  let finish!: (value: unknown) => void
  auth.value = { user: 'alice', token: 'alice-token' }
  vi.mocked(axios.get).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  await act(async () => render(<ConnectedApps />, container))
  expect(axios.get).toHaveBeenCalledTimes(1)
  vi.mocked(axios.get).mockResolvedValue({ data: { data: [] } })
  await act(async () => {
    auth.value = { user: 'bob', token: 'bob-token' }
    render(<ConnectedApps />, container)
  })
  await act(async () => finish({ data: { data: [grant] } }))
  expect(axios.get).toHaveBeenCalledTimes(2)
  expect(container.textContent).not.toContain('Synthetic companion')
})
