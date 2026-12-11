// @vitest-environment jsdom
import { signal } from '@preact/signals'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { Sidebar } from './Sidebar'

vi.mock('preact-iso', () => ({ useLocation: () => ({ url: '/' }) }))
vi.mock('../state/auth', () => ({
  auth: signal({ token: 'synthetic', user: 'synthetic' }),
  signupMode: signal('open'),
  ensureStatusLoaded: vi.fn(),
  logout: vi.fn(),
}))
vi.mock('./SidebarNavigation', () => ({ SidebarNavigation: () => null }))
vi.mock('./NotificationBell', () => ({ NotificationBellDropdown: () => null }))

let root: HTMLDivElement
const resized = vi.fn()
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() })
  root = document.createElement('div')
  document.body.append(root)
  window.addEventListener('resize', resized)
  act(() => render(<Sidebar />, root))
})
afterEach(() => {
  act(() => render(null, root))
  root.remove()
  window.removeEventListener('resize', resized)
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  resized.mockClear()
})

test('notifies charts after a mounted sidebar finishes its transition', () => {
  act(() => root.querySelector<HTMLButtonElement>('.sidebar-toggle')?.click())
  act(() => {
    vi.advanceTimersByTime(219)
  })
  expect(resized).not.toHaveBeenCalled()
  act(() => {
    vi.advanceTimersByTime(1)
  })
  expect(resized).toHaveBeenCalledTimes(1)
})

test('unmount cancels pending resize notifications', () => {
  act(() => root.querySelector<HTMLButtonElement>('.sidebar-toggle')?.click())
  act(() => render(null, root))
  act(() => {
    vi.advanceTimersByTime(220)
  })
  expect(resized).not.toHaveBeenCalled()
})
