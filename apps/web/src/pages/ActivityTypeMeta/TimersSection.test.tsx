// @vitest-environment jsdom
import { render } from 'preact'
import { expect, test, vi } from 'vitest'

import { newTimerDraft } from './timerEditor'
import { TimerEditor } from './TimersSection'

vi.mock('../../state/api', () => ({}))
vi.mock('../../components/TimerPlayer/runner', () => ({}))
vi.mock('../../components/TimerPlayer/TimerPlayer', () => ({}))

test('Enter saves only a valid, idle timer without submitting its parent', () => {
  const root = document.createElement('form')
  const parent = vi.fn()
  root.addEventListener('keydown', parent)
  root.addEventListener('submit', parent)
  const save = vi.fn()
  const show = (saving: boolean, count = 10) =>
    render(
      <TimerEditor
        key={count}
        initial={{ ...newTimerDraft(), count_in_s: count }}
        saving={saving}
        error=""
        onSave={save}
        onCancel={vi.fn()}
      />,
      root,
    )
  const enter = (selector: string, repeat = false) => {
    const input = root.querySelector(selector)
    if (!input) throw new Error('Missing timer field ' + selector)
    return input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, repeat }),
    )
  }
  show(false)
  expect(root.querySelector('form')).toBeNull()
  const seconds = root.querySelector<HTMLInputElement>('input[aria-label="Seconds"]')
  if (!seconds) throw new Error('Missing seconds input')
  seconds.value = '17'
  expect(seconds.checkValidity()).toBe(true)
  expect(enter('#timer-name')).toBe(false)
  expect(enter('#timer-count-in')).toBe(false)
  enter('#timer-name', true)
  enter('input[type=checkbox]')
  expect(save).toHaveBeenCalledTimes(2)
  show(true)
  enter('#timer-name')
  show(false, 301)
  enter('#timer-count-in')
  expect(save).toHaveBeenCalledTimes(2)
  expect(parent).not.toHaveBeenCalled()
  render(null, root)
})
