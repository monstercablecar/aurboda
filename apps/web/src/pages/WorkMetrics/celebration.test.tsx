// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { beforeEach, afterEach, expect, test, vi } from 'vitest'

import { WorkMetrics } from './index'
import { createWorkTemplate } from './onboarding'
const api = vi.hoisted(() => ({
  addCustomMetric: vi.fn(),
  addActivityTypeDefinition: vi.fn(),
  fetchBucketedMetrics: vi.fn(),
  fetchActivityTypeDefinitions: vi.fn(),
  fetchActivities: vi.fn(),
  fetchComments: vi.fn(),
  fetchCustomMetrics: vi.fn(),
  fetchUserSettings: vi.fn(),
  updateUserSettings: vi.fn(),
}))
const save = vi.hoisted(() => vi.fn())
vi.mock('../../state/api', () => api)
vi.mock('../../state/api/work', () => ({ saveWorkDay: save }))
vi.mock('../../state/auth', () => ({ auth: { value: { token: 'test', user: 'test' } } }))
let root: HTMLDivElement
let client: QueryClient
beforeEach(() => {
  vi.resetAllMocks()
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
  api.fetchBucketedMetrics.mockResolvedValue({ buckets: [] })
  api.fetchActivities.mockResolvedValue([])
  api.fetchComments.mockResolvedValue([])
  api.fetchCustomMetrics.mockResolvedValue([])
  api.fetchActivityTypeDefinitions.mockResolvedValue([])
  api.fetchUserSettings.mockResolvedValue({ work: createWorkTemplate('productivity') })
  save.mockResolvedValue({})
  root = document.createElement('div')
  document.body.append(root)
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
})
afterEach(() => {
  act(() => render(null, root))
  root.remove()
  client.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 25))
  })
}
async function mount() {
  act(() =>
    render(
      <QueryClientProvider client={client}>
        <WorkMetrics />
      </QueryClientProvider>,
      root,
    ),
  )
  for (let n = 0; n < 4; n++) await settle()
}
function enterNote() {
  act(() => {
    const input = root.querySelector('textarea')!
    input.value = 'Work draft'
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function clickSave() {
  enterNote()
  act(() =>
    [...root.querySelectorAll('button')].find((b) => b.textContent === 'Apply draft to data')!.click(),
  )
  await settle()
  await settle()
}
test('new successful day celebrates once even if refreshed data remains empty', async () => {
  await mount()
  await clickSave()
  expect(root.querySelector('.celebration-workday')).not.toBeNull()
  act(() => root.querySelector<HTMLButtonElement>('.celebration-dismiss')!.click())
  await clickSave()
  expect(root.querySelector('.celebration-overlay')).toBeNull()
})
test('existing metrics and failed saves do not celebrate', async () => {
  api.fetchBucketedMetrics.mockResolvedValue({
    buckets: [{ start: new Date().toISOString(), metrics: { existing: { avg: 1, sum: 1 } } }],
  })
  await mount()
  await clickSave()
  expect(root.querySelector('.celebration-overlay')).toBeNull()
  save.mockRejectedValue(new Error('Save failed'))
  await clickSave()
  expect(root.querySelector('.celebration-overlay')).toBeNull()
  expect(root.textContent).toContain('Save failed')
})
test('changing selected day while saving does not show the old day celebration', async () => {
  let resolveSave: () => void = () => {}
  save.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        resolveSave = resolve
      }),
  )
  await mount()
  enterNote()
  act(() =>
    [...root.querySelectorAll('button')].find((b) => b.textContent === 'Apply draft to data')!.click(),
  )
  act(() => {
    const input = root.querySelector<HTMLInputElement>('input[type=date]')!
    input.value = '2026-01-02'
    input.dispatchEvent(new Event('change', { bubbles: true }))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await settle()
  await act(async () => resolveSave())
  await settle()
  expect(root.querySelector('.celebration-overlay')).toBeNull()
})

test('empty drafts do not apply data', async () => {
  await mount()
  const button = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Apply draft to data')!
  expect(button.disabled).toBe(true)
  act(() => button.click())
  expect(save).not.toHaveBeenCalled()
})
test('applied drafts remain editable and survive remount', async () => {
  await mount()
  await clickSave()
  act(() => render(null, root))
  await mount()
  expect(root.querySelector('textarea')!.value).toBe('Work draft')
  expect(root.textContent).toContain('Draft restored')
})
test('five minute autosave retries current edits after storage recovers without applying data', async () => {
  await mount()
  const write = vi.spyOn(localStorage, 'setItem')
  write.mockImplementationOnce(() => {
    throw new Error('Storage unavailable')
  })
  enterNote()
  expect(write).toHaveBeenCalledTimes(1)
  vi.useFakeTimers()
  // Existing interval uses the real clock; remount to install it under fake time.
  act(() => render(null, root))
  act(() =>
    render(
      <QueryClientProvider client={client}>
        <WorkMetrics />
      </QueryClientProvider>,
      root,
    ),
  )
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1)
  })
  write.mockClear()
  write.mockImplementationOnce(() => {
    throw new Error('Storage unavailable')
  })
  enterNote()
  await act(async () => {
    await vi.advanceTimersByTimeAsync(299998)
  })
  expect(write).toHaveBeenCalledTimes(1)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1)
  })
  expect(write).toHaveBeenCalledTimes(2)
  expect(write.mock.calls[1][1]).toContain('Work draft')
  expect(save).not.toHaveBeenCalled()
})

for (const externalAction of ['edit', 'clear']) {
  for (const failedWrite of [false, true]) {
    test(`autosave respects another tab's ${externalAction} after ${failedWrite ? 'failed' : 'successful'} write`, async () => {
      await mount()
      vi.useFakeTimers()
      act(() => render(null, root))
      act(() =>
        render(
          <QueryClientProvider client={client}>
            <WorkMetrics />
          </QueryClientProvider>,
          root,
        ),
      )
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1)
      })
      const write = vi.spyOn(localStorage, 'setItem')
      enterNote()
      const key = write.mock.calls[0][0]
      const current = JSON.parse(localStorage.getItem(key)!)
      // A failed later edit must also yield to newer storage from another tab.
      if (failedWrite) {
        write.mockImplementationOnce(() => {
          throw new Error('Temporary failure')
        })
        enterNote()
      }
      if (externalAction === 'clear') localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify({ ...current, note: 'Other tab edit' }))
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300000)
      })
      if (externalAction === 'clear') expect(localStorage.getItem(key)).toBeNull()
      else {
        const stored = JSON.parse(localStorage.getItem(key)!)
        expect(stored.note).toBe('Other tab edit')
        expect(stored.values).toEqual(current.values)
      }
      expect(save).not.toHaveBeenCalled()
    })
  }
}

test('an unchanged tab does not invalidate another tab pending retry', async () => {
  const timers = vi.spyOn(globalThis, 'setInterval')
  const other = document.createElement('div')
  document.body.append(other)
  try {
    await mount()
    enterNote()
    const activeTimer = () =>
      timers.mock.calls.filter(([, delay]) => delay === 300000).at(-1)![0] as () => void
    const firstTimer = activeTimer()
    act(() =>
      render(
        <QueryClientProvider client={client}>
          <WorkMetrics />
        </QueryClientProvider>,
        other,
      ),
    )
    await settle()
    await settle()
    const secondTimer = activeTimer()
    const write = vi.spyOn(localStorage, 'setItem')
    const key = [...write.mock.calls][0]?.[0]
    write.mockImplementationOnce(() => {
      throw new Error('Temporary storage failure')
    })
    act(() => {
      const input = root.querySelector('textarea')!
      input.value = 'Pending newer edit'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const draftKey = key ?? write.mock.calls[0][0]
    const before = localStorage.getItem(draftKey)
    act(() => secondTimer())
    expect(localStorage.getItem(draftKey)).toBe(before)
    expect(write).toHaveBeenCalledTimes(1)
    act(() => firstTimer())
    expect(JSON.parse(localStorage.getItem(draftKey)!).note).toBe('Pending newer edit')
    expect(write).toHaveBeenCalledTimes(2)
    expect(save).not.toHaveBeenCalled()
  } finally {
    act(() => render(null, other))
    other.remove()
    timers.mockRestore()
  }
})
