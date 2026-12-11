import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, expect, test, vi } from 'vitest'

// @vitest-environment jsdom
import type * as FeedbackApi from '../../state/api/feedback'

import { SessionBoundary } from '../../components/SessionBoundary'
import { listFeedback, updateFeedback } from '../../state/api/feedback'
import { auth } from '../../state/auth'
import { Feedback } from './index'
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
vi.mock('../../state/api/feedback', async (importOriginal) => ({
  ...(await importOriginal<typeof FeedbackApi>()),
  listFeedback: vi.fn(),
  updateFeedback: vi.fn(),
}))
let root: HTMLDivElement
const item = {
  id: crypto.randomUUID(),
  category: 'bug' as const,
  status: 'new' as const,
  title: 'Synthetic broken button',
  message: 'Steps to reproduce',
  submitted_by: 'alice',
  created_at: '2026-12-03T10:00:00Z',
  updated_at: '2026-12-03T10:00:00Z',
  attachments: [],
}
afterEach(() => {
  if (root) {
    act(() => render(null, root))
    root.remove()
  }
  vi.clearAllMocks()
})
const mount = (is_admin: boolean) => {
  root = document.createElement('div')
  document.body.append(root)
  act(() => {
    auth.value = { user: 'admin', token: 'synthetic', is_admin }
    render(
      <SessionBoundary>
        <Feedback />
      </SessionBoundary>,
      root,
    )
  })
}
test('ordinary users cannot load the inbox or export button', () => {
  mount(false)
  expect(listFeedback).not.toHaveBeenCalled()
  expect(root.textContent).toContain('Administrator access is required')
  expect(root.textContent).not.toContain('Export all feedback')
})
test('admin can review, filter, paginate, and sees a dedicated all-feedback export', async () => {
  vi.mocked(listFeedback).mockResolvedValue({
    success: true,
    items: [item],
    next_cursor: crypto.randomUUID(),
  })
  mount(true)
  await vi.waitFor(() => expect(root.textContent).toContain(item.title))
  expect(root.textContent).toContain('Export all feedback (.json)')
  const category = root.querySelectorAll('select')[0]
  await act(async () => {
    category.value = 'feature'
    category.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await vi.waitFor(() =>
    expect(listFeedback).toHaveBeenLastCalledWith(
      expect.objectContaining({ category: 'feature', before: undefined }),
      expect.any(AbortSignal),
    ),
  )
  const next = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Next')!
  await vi.waitFor(() => expect(next.disabled).toBe(false))
  await act(async () => next.click())
  await vi.waitFor(() =>
    expect(listFeedback).toHaveBeenLastCalledWith(
      expect.objectContaining({ before: expect.any(String) }),
      expect.any(AbortSignal),
    ),
  )
  vi.mocked(updateFeedback).mockResolvedValue({ success: true, data: { ...item, status: 'reviewing' } })
  await vi.waitFor(() => expect(root.querySelector('.feedback-card select')).not.toBeNull())
  const status = root.querySelector('.feedback-card select') as HTMLSelectElement
  await act(async () => {
    status.value = 'reviewing'
    status.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await vi.waitFor(() => expect(updateFeedback).toHaveBeenCalledWith(item.id, { status: 'reviewing' }))
})
test('admin revocation unmounts loaded feedback immediately', async () => {
  vi.mocked(listFeedback).mockResolvedValue({ success: true, items: [item], next_cursor: null })
  mount(true)
  await vi.waitFor(() => expect(root.textContent).toContain(item.title))
  act(() => {
    auth.value = { ...auth.value, is_admin: false }
  })
  expect(root.textContent).not.toContain(item.title)
  expect(root.textContent).not.toContain('Export all feedback')
})
