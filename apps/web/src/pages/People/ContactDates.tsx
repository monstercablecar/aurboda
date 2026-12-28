import type { Person } from '@aurboda/api-spec'

import { useState } from 'preact/hooks'

import { auth } from '../../state/auth'
import { contactOf, parseVCards, type Contact } from './vcard'

type Dates = NonNullable<Person['important_dates']>
export function addContactDates(dates: Dates, contact: Contact) {
  const next = [...dates]
  for (const date of contact.dates) {
    const [year, month, day] = date.date.replace(/^--/, '0-').split('-').map(Number)
    if (
      next.some(
        (d) =>
          d.kind === date.kind &&
          d.month === month &&
          d.day === day &&
          (date.kind === 'birthday' || d.label === date.label),
      )
    ) {
      continue
    }
    next.push({
      id: crypto.randomUUID(),
      label: date.label,
      year: year || undefined,
      month,
      day,
      kind: date.kind,
      recurs_annually: true,
    })
  }
  return next
}
export function ContactDates({ dates, change }: { dates: Dates; change: (dates: Dates) => void }) {
  const [contacts, setContacts] = useState<Contact[]>([])
  const [message, setMessage] = useState('')
  const [session] = useState(auth.value.token)
  if (session !== auth.value.token) return null
  const load = async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    setContacts([])
    setMessage('')
    if (file.size > 2 * 1024 * 1024) {
      setMessage('Choose a vCard file under 2 MB.')
      return
    }
    try {
      const cards = parseVCards(await file.text())
        .map(contactOf)
        .filter((c): c is Contact => !!c?.dates.length)
      if (session !== auth.value.token) return
      setContacts(cards)
      if (!cards.length) setMessage('No birthdays or anniversaries found.')
    } catch {
      setMessage('Could not read this vCard file.')
    }
  }
  return (
    <details>
      <summary>Import dates from Nextcloud Contacts</summary>
      <p>
        Choose an exported vCard file. Only the dates you add to this profile are saved when you save the
        form.
      </p>
      <input type="file" accept=".vcf,text/vcard" onChange={(e) => void load(e.currentTarget)} />
      {contacts.length > 0 && (
        <select
          aria-label="Contact to import"
          value=""
          onChange={(e) => {
            const item = contacts[Number(e.currentTarget.value)]
            if (!item || !e.currentTarget.value || session !== auth.value.token) return
            const next = addContactDates(dates, item)
            if (next.length > 50) {
              setMessage('This profile can hold 50 dates.')
              return
            }
            change(next)
            setMessage('Added ' + (next.length - dates.length) + ' dates. Review them before saving.')
            setContacts([])
          }}
        >
          <option value="">Select a contact</option>
          {contacts.map((c, i) => (
            <option key={i} value={String(i)}>
              {c.name} · {c.dates.length} dates
            </option>
          ))}
        </select>
      )}
      <p role="status">{message}</p>
    </details>
  )
}
