// @vitest-environment jsdom
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, expect, test, vi } from 'vitest'

import { TagsInput } from './TagsInput'

const container = document.createElement('div')
afterEach(() => act(() => render(null, container)))

const input = () => container.querySelector('input')!
const type = (text: string) => {
  act(() => {
    input().value = text
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
}

test('keeps commas and spaces while typing successive tags and receiving autosave updates', () => {
  let tags: string[] = []
  const update = (next: string[]) => {
    tags = next
    render(<TagsInput tags={tags} onChange={update} />, container)
  }
  act(() => render(<TagsInput tags={tags} onChange={update} />, container))
  for (const character of 'First, Second, Third') {
    const next = input().value + character
    type(next)
    expect(input().value).toBe(next)
  }
  expect(tags).toEqual(['First', 'Second', 'Third'])
  type('First, Second, Third, ')
  act(() => render(<TagsInput tags={[...tags]} onChange={update} />, container))
  expect(input().value).toBe('First, Second, Third, ')
})

test('pasted tags are trimmed and deduplicated without rewriting the input', () => {
  const change = vi.fn()
  act(() => render(<TagsInput tags={[]} onChange={change} />, container))
  type(' First, ,Second,First, Third  ,')
  expect(change).toHaveBeenLastCalledWith(['First', 'Second', 'Third'])
  expect(input().value).toBe(' First, ,Second,First, Third  ,')
})

test('explains which tags are saved when pasting more than the 30-tag limit', async () => {
  const change = vi.fn()
  act(() => render(<TagsInput tags={[]} onChange={change} />, container))
  const tags = Array.from({ length: 31 }, (_, index) => `Tag ${index}`)
  type(tags.join(','))
  expect(change).toHaveBeenLastCalledWith(tags.slice(0, 30))
  await act(async () => render(<TagsInput tags={tags.slice(0, 30)} onChange={change} />, container))
  expect(input().value).toBe(tags.join(','))
  expect(container.querySelector('[role=alert]')?.textContent).toContain(
    'Only the first 30 unique tags are saved',
  )
  expect(input().getAttribute('aria-invalid')).toBe('true')
  type(tags.slice(0, 30).join(','))
  expect(container.querySelector('[role=alert]')).toBeNull()
  expect(input().getAttribute('aria-invalid')).toBeNull()
})

test('loads existing tags and updates when a different draft or revision is loaded', async () => {
  const change = vi.fn()
  await act(async () => render(<TagsInput tags={['First', 'Second']} onChange={change} />, container))
  expect(input().value).toBe('First, Second')
  await act(async () => render(<TagsInput tags={['Restored']} onChange={change} />, container))
  expect(input().value).toBe('Restored')
  expect(change).not.toHaveBeenCalled()
})

test('can remove all tags', () => {
  const change = vi.fn()
  act(() => render(<TagsInput tags={['First', 'Second']} onChange={change} />, container))
  type('')
  expect(input().value).toBe('')
  expect(change).toHaveBeenLastCalledWith([])
})
