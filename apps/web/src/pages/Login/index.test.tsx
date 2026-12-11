// @vitest-environment jsdom
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { expect, test, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ login: vi.fn(), route: vi.fn() }))
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: [] }) }))
vi.mock('preact-iso', () => ({ useLocation: () => ({ route: mocks.route, query: {} }) }))
vi.mock('../../state/api', () => ({ fetchOidcProviders: vi.fn(), startOidcLogin: vi.fn() }))
vi.mock('../../state/auth', () => ({
  auth: { value: {} },
  ensureStatusLoaded: vi.fn(),
  login: mocks.login,
  loginWithPasskey: vi.fn(),
  signupAllowed: { value: true },
}))
import { Login } from './index'
test('offers Forgot password only after a rejected password login', async () => {
  const root = document.createElement('div')
  document.body.append(root)
  mocks.login.mockResolvedValue({ success: false, error: 'Login failed' })
  act(() => render(<Login />, root))
  expect(root.textContent).not.toContain('Forgot password')
  await act(async () => {
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await Promise.resolve()
  })
  expect(root.textContent).toContain('Forgot password')
  act(() => render(null, root))
  root.remove()
})
