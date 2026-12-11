import { useEffect, useState } from 'preact/hooks'

const parseTags = (text: string) => [
  ...new Set(
    text
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean),
  ),
]

export function TagsInput({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const [text, setText] = useState(() => tags.join(', '))

  useEffect(() => {
    setText((current) => {
      const parsed = parseTags(current).slice(0, 30)
      return parsed.length === tags.length && parsed.every((tag, index) => tag === tags[index])
        ? current
        : tags.join(', ')
    })
  }, [tags])

  return (
    <>
      <input
        value={text}
        aria-invalid={parseTags(text).length > 30 || undefined}
        onInput={(event) => {
          const next = event.currentTarget.value
          setText(next)
          onChange(parseTags(next).slice(0, 30))
        }}
      />
      {parseTags(text).length > 30 && (
        <span role="alert">Only the first 30 unique tags are saved. Remove a tag to add another.</span>
      )}
    </>
  )
}
