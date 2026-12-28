import { useEffect, useState } from 'preact/hooks'

import { API_URL } from '../config'
import { auth } from '../state/auth'

type Source = 'activitywatch' | 'android-usage'
interface Key {
  id: string
  source: Source
  created_at: string
  expires_at: string
}
export function UploadKeys() {
  const [session] = useState(auth.value.token)
  const [keys, setKeys] = useState<Key[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [secret, setSecret] = useState('')
  const [edit, setEdit] = useState('')
  const [days, setDays] = useState(365)
  const [source, setSource] = useState<Source>('activitywatch')
  const request = async (method: string, id = '') => {
    if (!session || session !== auth.value.token) return
    const headers = { Authorization: 'Bearer ' + session, 'Content-Type': 'application/json' }
    const path = API_URL + '/auth/upload-keys'
    setBusy(true)
    setError('')
    try {
      if (method !== 'GET') {
        const result = await fetch(path + (id ? '/' + id : ''), {
          method,
          headers,
          body: method === 'DELETE' ? undefined : JSON.stringify({ source, days }),
        })
        if (!result.ok) throw new Error('Unable to update key')
        const data = await result.json()
        if (session !== auth.value.token) return
        setSecret(data.token ?? '')
        setEdit('')
      }
      const list = await fetch(path, { headers, cache: 'no-store' })
      if (!list.ok) throw new Error('Key list unavailable')
      const data = await list.json()
      if (session === auth.value.token) setKeys(data.keys)
    } catch {
      setError('Could not refresh upload keys. Check your connection and reload before retrying.')
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    const load = () => void request('GET')
    load()
    window.addEventListener('upload-key-created', load)
    return () => window.removeEventListener('upload-key-created', load)
  }, [session])
  if (!session || auth.value.token !== session) return null
  return (
    <section class="settings-section">
      <h2>Upload keys</h2>
      <p>
        Each key can sync one source. ActivityWatch responses include the device’s event count and earliest
        and latest timestamps. The desktop installer creates an ActivityWatch key for one year.
      </p>
      {keys.map((key) => (
        <KeyRow
          key={key.id}
          item={key}
          busy={busy}
          revoke={() => void request('DELETE', key.id)}
          edit={() => {
            setEdit(key.id)
            setSource(key.source)
            setDays(Math.max(1, Math.ceil((Date.parse(key.expires_at) - Date.now()) / 86400000)))
          }}
        />
      ))}
      <h3>{edit ? 'Change key ' + edit.slice(0, 8) : 'New upload key'}</h3>
      <label>
        Source{' '}
        <select disabled={busy} value={source} onChange={(e) => setSource(e.currentTarget.value as Source)}>
          <option value="activitywatch">ActivityWatch</option>
          <option value="android-usage">Android usage</option>
        </select>
      </label>
      <label>
        {' '}
        Days from today{' '}
        <input
          disabled={busy}
          type="number"
          min="1"
          max="3650"
          value={days}
          onInput={(e) => setDays(e.currentTarget.valueAsNumber)}
        />
      </label>
      <button
        type="button"
        disabled={busy || !Number.isInteger(days) || days < 1 || days > 3650}
        onClick={() => void request(edit ? 'PATCH' : 'POST', edit)}
      >
        {edit ? 'Apply changes' : 'Create key'}
      </button>
      {edit && (
        <button type="button" onClick={() => setEdit('')}>
          Cancel
        </button>
      )}
      {secret && (
        <p>
          Copy this key now. It is shown only once.{' '}
          <input
            aria-label="New upload key"
            readOnly
            value={secret}
            onClick={(e) => e.currentTarget.select()}
          />
          <button type="button" onClick={() => setSecret('')}>
            Hide
          </button>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
function KeyRow({
  item,
  busy,
  revoke,
  edit,
}: {
  item: Key
  busy: boolean
  revoke: () => void
  edit: () => void
}) {
  const expires = new Date(item.expires_at)
  const left = expires.getTime() - Date.now()
  return (
    <p>
      {item.source} · {item.id.slice(0, 8)} · {left <= 0 ? 'Expired' : 'Expires'}{' '}
      {expires.toLocaleDateString()}{' '}
      {left > 0 && left <= 7 * 86400000 && <strong role="status">Expires within a week. </strong>}
      {left > 0 && (
        <button type="button" disabled={busy} onClick={edit}>
          Edit
        </button>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          if (window.confirm('Revoke this upload key? The device will need a new one.')) revoke()
        }}
      >
        Revoke
      </button>
    </p>
  )
}
