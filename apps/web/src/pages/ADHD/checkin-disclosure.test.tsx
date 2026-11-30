// @vitest-environment jsdom
import type { AdhdState } from '@aurboda/api-spec'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { ADHD } from './index'

vi.mock('../../state/auth', () => ({
  auth: { value: { user: 'synthetic', token: 'synthetic' }, subscribe: () => () => {} },
}))
const state: AdhdState = {
  settings: {
    paused: false,
    reminders_enabled: false,
    timezone: 'UTC',
    prompt_times: [],
    daily_budget: 1,
    quiet_start: '21:00',
    quiet_end: '09:00',
    novelty: 'off',
    low_stimulation: true,
  },
  settings_revision: 1,
  records: [],
  observations: [],
  strategies: [],
  hypotheses: [],
  legacy: [],
  items: [
    {
      id: 'energy_now_v1',
      version: 1,
      prompt: 'How much energy do you have right now?',
      anchors: ['None', 'Low', 'Moderate', 'Good', 'High'],
      construct: 'Usable energy',
      recall: 'Right now',
      applicability: 'All phases',
      decision: 'Choose a sustainable action',
    },
  ],
}
let root: HTMLDivElement
let client: QueryClient
const mount = () =>
  act(() =>
    render(
      <QueryClientProvider client={client}>
        <ADHD />
      </QueryClientProvider>,
      root,
    ),
  )
const click = (text: string) =>
  act(() => {
    const button = [...root.querySelectorAll('button')].find((element) =>
      element.textContent?.includes(text),
    )!
    button.click()
  })
const contextEditor = () => root.querySelector<HTMLInputElement>('input[list="adhd-recent-targets"]')!
const disclosure = () => contextEditor().closest('details')!
const typeTarget = (text: string) => {
  const input = contextEditor()
  input.focus()
  for (let length = 1; length <= text.length; length++) {
    act(() => {
      input.value = text.slice(0, length)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(disclosure().open).toBe(true)
    expect(document.activeElement).toBe(input)
  }
}
beforeEach(() => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
  root = document.createElement('div')
  document.body.append(root)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(['adhd'], state)
  client.setQueryData(['adhd-task-picker'], { success: true, data: [] })
})
afterEach(() => {
  act(() => render(null, root))
  root.remove()
  client.clear()
  vi.unstubAllGlobals()
})
test('typing a full target keeps the check context open and focused; manual collapse remains available', () => {
  mount()
  click('Take a quick check')
  typeTarget('Write one sentence')
  expect(root.textContent).toContain('How much energy do you have right now?')
  expect(disclosure().querySelector('select')).not.toBeNull()
  act(() => {
    disclosure().open = false
    disclosure().dispatchEvent(new Event('toggle'))
  })
  expect(disclosure().open).toBe(false)
  act(() => {
    client.setQueryData(['adhd'], { ...state, settings_revision: 2 })
  })
  expect(disclosure().open).toBe(false)
  act(() => {
    disclosure().open = true
    disclosure().dispatchEvent(new Event('toggle'))
  })
  expect(contextEditor().value).toBe('Write one sentence')
})
test('restored target drafts can be reopened and edited without closing after the first letter', () => {
  mount()
  click('Take a quick check')
  typeTarget('Draft sentence')
  act(() => render(null, root))
  mount()
  click('Take a quick check')
  expect(contextEditor().value).toBe('Draft sentence')
  expect(disclosure().open).toBe(false)
  act(() => {
    disclosure().open = true
    disclosure().dispatchEvent(new Event('toggle'))
  })
  typeTarget('Updated draft sentence')
})
