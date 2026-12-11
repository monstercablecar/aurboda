import type { JournalTagUsage } from '@aurboda/api-spec'

import { useEffect, useId, useRef, useState } from 'preact/hooks'

import { stepActiveIndex } from '../../components/knownValueSuggestions'
import '../../components/KnownValuesInput.css'
import { searchFold } from '../../utils/searchFold'

const MAX_TAGS = 30
const inFinalTag = (input: HTMLInputElement): boolean =>
  (input.selectionStart ?? input.value.length) > input.value.lastIndexOf(',')
const parseTags = (text: string) => [
  ...new Set(
    text
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean),
  ),
]

const suggestTags = (options: JournalTagUsage[], prior: string, partial: string): JournalTagUsage[] => {
  const saved = parseTags(prior)
  if (saved.length >= MAX_TAGS) return []
  const existing = new Set(saved)
  const needle = searchFold(partial)
  return options
    .map((option) => ({ ...option, folded: searchFold(option.value) }))
    .filter(
      ({ value, folded }) =>
        !value.includes(',') && value !== partial.trim() && !existing.has(value) && folded.includes(needle),
    )
    .sort(
      (a, b) =>
        Number(b.folded.startsWith(needle)) - Number(a.folded.startsWith(needle)) || b.count - a.count,
    )
    .slice(0, 8)
}

export function TagsInput({
  tags,
  onChange,
  options = [],
  id,
}: {
  tags: string[]
  onChange: (tags: string[]) => void
  options?: JournalTagUsage[]
  id?: string
}) {
  const listId = useId()
  const input = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(() => tags.join(', '))
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [atFinalTag, setAtFinalTag] = useState(true)
  const prior = text.slice(0, text.lastIndexOf(',') + 1)
  const suggestions = open && atFinalTag ? suggestTags(options, prior, text.slice(prior.length)) : []
  const expanded = suggestions.length > 0

  useEffect(() => {
    setText((current) => {
      const parsed = parseTags(current).slice(0, MAX_TAGS)
      return parsed.length === tags.length && parsed.every((tag, index) => tag === tags[index])
        ? current
        : tags.join(', ')
    })
  }, [tags])

  const update = (next: string) => {
    setText(next)
    onChange(parseTags(next).slice(0, MAX_TAGS))
  }
  const trackCaret = (field: HTMLInputElement) => {
    const finalTag = inFinalTag(field)
    setAtFinalTag(finalTag)
    if (!finalTag) setActive(-1)
  }
  const pick = (option: JournalTagUsage) => {
    if (!input.current || !inFinalTag(input.current)) return
    update(`${prior ? `${prior} ` : ''}${option.value}, `)
    setActive(-1)
    setOpen(false)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing || !input.current || !inFinalTag(input.current)) return
    if (event.key === 'Escape' && expanded) {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    } else if (event.key === 'Enter' && suggestions[active]) {
      event.preventDefault()
      pick(suggestions[active])
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (options.length === 0) return
      event.preventDefault()
      setOpen(true)
      setActive(stepActiveIndex(active, event.key === 'ArrowDown' ? 1 : -1, suggestions.length))
    }
  }
  const overLimit = parseTags(text).length > MAX_TAGS
  return (
    <div>
      <span class="known-values">
        <input
          id={id}
          ref={input}
          value={text}
          autoComplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? listId : undefined}
          aria-activedescendant={suggestions[active] ? `${listId}-${active}` : undefined}
          aria-invalid={overLimit || undefined}
          onFocus={(event) => {
            trackCaret(event.currentTarget)
            setOpen(true)
          }}
          onClick={(event) => {
            trackCaret(event.currentTarget)
            setOpen(true)
          }}
          onSelect={(event) => trackCaret(event.currentTarget)}
          onKeyUp={(event) => trackCaret(event.currentTarget)}
          onBlur={() => {
            setActive(-1)
            setOpen(false)
          }}
          onInput={(event) => {
            trackCaret(event.currentTarget)
            setActive(-1)
            setOpen(true)
            update(event.currentTarget.value)
          }}
          onKeyDown={onKeyDown}
        />
        {expanded && (
          <ul
            id={listId}
            role="listbox"
            class="known-values-list"
            onMouseDown={(event) => event.preventDefault()}
          >
            {suggestions.map((option, index) => (
              <li
                key={option.value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={active === index}
                class={`known-values-option${active === index ? ' active' : ''}`}
                onClick={() => pick(option)}
              >
                <span class="known-values-value">{option.value}</span>
                <span class="known-values-count">{option.count}×</span>
              </li>
            ))}
          </ul>
        )}
      </span>
      {overLimit && (
        <span role="alert">Only the first 30 unique tags are saved. Remove a tag to add another.</span>
      )}
    </div>
  )
}
