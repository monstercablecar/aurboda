// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  status: vi.fn(),
  change: vi.fn(),
  reset: vi.fn(),
  logout: vi.fn(),
  route: vi.fn(),
  auth: { value: { user: 'alice', token: 'synthetic' } },
}))
vi.mock('../state/api/account-password', () => ({
  fetchPasswordStatus: api.status,
  changeMyPassword: api.change,
  resetAdminUserPassword: api.reset,
}))
vi.mock('../state/auth', () => ({ auth: api.auth, logout: api.logout }))
vi.mock('preact-iso', () => ({ useLocation: () => ({ path: '/private-deep-link', route: api.route }) }))

import { passwordChangeRequired } from '../state/passwordChange'
import { PasswordChangeBoundary } from './PasswordChangeBoundary'

let root: HTMLDivElement
let client: QueryClient
beforeEach(() => {
  root = document.createElement('div')
  document.body.append(root)
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  api.status.mockReset().mockResolvedValue(false)
  api.change.mockReset().mockResolvedValue(true)
  api.route.mockClear()
  api.logout.mockClear()
  passwordChangeRequired.value = false
})
afterEach(() => {
  act(() => render(null, root))
  root.remove()
  client.clear()
})
const mount = async () => {
  await act(async () =>
    render(
      <QueryClientProvider client={client}>
        <PasswordChangeBoundary>
          <p>
            Private app and Hide guide <button>Feedback</button>
          </p>
        </PasswordChangeBoundary>
      </QueryClientProvider>,
      root,
    ),
  )
  await flush()
}
const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 15))
  })
const input = (id: string, value: string) => {
  const field = root.querySelector<HTMLInputElement>(`#${id}`)
  if (!field) throw new Error('Missing password field')
  act(() => {
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

test('private app and onboarding never mount until password status is known', async () => {
  let finish: ((value: boolean) => void) | undefined
  api.status.mockReturnValue(
    new Promise<boolean>((resolve) => {
      finish = resolve
    }),
  )
  await mount()
  expect(root.textContent).toContain('Checking account access')
  expect(root.textContent).not.toContain('Private app')
  await act(async () => {
    finish?.(true)
  })
  await flush()
  expect(root.textContent).toContain('Choose your own password')
  expect(root.textContent).not.toContain('Hide guide')
  expect(root.textContent).not.toContain('Feedback')
  expect(api.route).toHaveBeenCalledWith('/change-password', true)
  expect(
    [...root.querySelectorAll('button')].some((button) => /skip|hide guide/i.test(button.textContent ?? '')),
  ).toBe(false)
})

test('normal accounts reach the app and server enforcement moves an open tab into required change', async () => {
  await mount()
  expect(root.textContent).toContain('Private app')
  act(() => {
    passwordChangeRequired.value = true
  })
  await flush()
  expect(root.textContent).toContain('Choose your own password')
  expect(root.textContent).not.toContain('Private app')
})

test('saving the mandatory new password clears the local session and requires fresh sign-in', async () => {
  api.status.mockResolvedValue(true)
  await mount()
  input('account-password-current', 'synthetic starter')
  input('account-password-new', 'synthetic own password')
  input('account-password-repeat', 'synthetic own password')
  await act(async () => {
    root.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  expect(api.change).toHaveBeenCalledWith({
    current_password: 'synthetic starter',
    new_password: 'synthetic own password',
  })
  expect(api.logout).toHaveBeenCalledOnce()
  expect(api.route).toHaveBeenCalledWith('/login?password_changed=1', true)
})

test('an unavailable status store fails closed and offers retry or fresh sign-in', async () => {
  api.status.mockRejectedValue(new Error('synthetic store failure'))
  await mount()
  expect(root.textContent).not.toContain('Private app')
  expect(root.textContent).toContain('Retry')
  expect(root.textContent).toContain('Sign out')
})
