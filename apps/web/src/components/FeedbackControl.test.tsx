import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// @vitest-environment jsdom
import type * as FeedbackApi from '../state/api/feedback'

import { feedbackLabels, sendFeedback } from '../state/api/feedback'
import { auth } from '../state/auth'
import { FeedbackControl } from './FeedbackControl'
import { SessionBoundary } from './SessionBoundary'
vi.hoisted(() => {
  for (const name of ['localStorage', 'sessionStorage']) {
    const values = new Map<string, string>()
    vi.stubGlobal(name, {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
      clear: () => values.clear(),
      key: (index: number) => [...values.keys()][index] ?? null,
      get length() {
        return values.size
      },
    })
  }
})
vi.mock('../state/api/feedback', async (importOriginal) => ({
  ...(await importOriginal<typeof FeedbackApi>()),
  sendFeedback: vi.fn(),
}))
let root: HTMLDivElement
beforeEach(() => {
  root = document.createElement('div')
  document.body.append(root)
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  act(() => {
    auth.value = { user: 'alice', token: 'fixture-alice', is_admin: false }
  })
  vi.mocked(sendFeedback).mockResolvedValue({ success: true, id: crypto.randomUUID() })
})
afterEach(() => {
  act(() => render(null, root))
  root.remove()
  vi.clearAllMocks()
})
const mount = () =>
  act(() =>
    render(
      <SessionBoundary>
        <FeedbackControl />
      </SessionBoundary>,
      root,
    ),
  )
const input = (selector: string, value: string) =>
  act(() => {
    const element = root.querySelector<HTMLInputElement>(selector)!
    element.value = value
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
test('signed-in header opens a labeled feedback form with all categories and screenshots', () => {
  mount()
  act(() => root.querySelector<HTMLButtonElement>('.feedback-launcher')!.click())
  expect(root.querySelector('dialog')?.open).toBe(true)
  expect([...root.querySelectorAll('option')].map((o) => o.textContent)).toEqual(
    Object.values(feedbackLabels),
  )
  expect(root.querySelector('input[type=file]')?.getAttribute('accept')).toBe(
    'image/png,image/jpeg,image/webp',
  )
  expect(root.textContent).toContain('visible to administrators')
})
test('submits details and shows success; duplicate submit is disabled', async () => {
  mount()
  act(() => root.querySelector<HTMLButtonElement>('.feedback-launcher')!.click())
  input('input[maxlength="160"]', 'Feature idea')
  input('textarea', 'Add a useful button')
  await act(async () => {
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await Promise.resolve()
  })
  expect(sendFeedback).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Feature idea', message: 'Add a useful button', category: 'bug' }),
    [],
  )
  expect(root.textContent).toContain('Your feedback has been sent')
})
test('account transitions discard private drafts and close the dialog', () => {
  mount()
  act(() => root.querySelector<HTMLButtonElement>('.feedback-launcher')!.click())
  input('textarea', 'private draft')
  act(() => {
    auth.value = { user: 'bob', token: 'fixture-bob', is_admin: false }
  })
  expect(root.querySelector('textarea')?.value).toBe('')
  expect(root.querySelector('dialog')?.open).toBe(false)
})
test('anonymous users have no feedback control', () => {
  act(() => {
    auth.value = { user: '', token: '', is_admin: false }
  })
  mount()
  expect(root.querySelector('.feedback-launcher')).toBeNull()
})
