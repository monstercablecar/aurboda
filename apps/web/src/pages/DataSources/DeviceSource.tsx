import { useState, useEffect, useCallback } from 'preact/hooks'

import { API_URL } from '../../config'
import { completeOAuth } from '../../state/api/sync'
import { auth } from '../../state/auth'
import { useOAuthCompletion, callbackErrorText } from './oauthReturn'
type Provider = 'wahoo' | 'withings'
function Device({ source, session }: { source: Provider; session: string }) {
  const label = source === 'wahoo' ? 'Wahoo' : 'Withings'
  const [status, setStatus] = useState<{ connected: boolean; configured: boolean }>()
  const [error, setError] = useState<string | null>(callbackErrorText(label))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const request = useCallback(
    async (path: string, method = 'GET') => {
      if (session !== auth.value.token) throw new Error('Account changed')
      const response = await fetch(API_URL + path, {
        method,
        headers: { Authorization: 'Bearer ' + session },
        cache: 'no-store',
      })
      if (!response.ok || session !== auth.value.token) throw new Error('Request failed')
      return response.json()
    },
    [session],
  )
  const refresh = useCallback(async () => {
    try {
      setStatus(await request('/auth/' + source + '/status'))
    } catch {
      setError('Cannot check this connection.')
    }
  }, [request, source])
  const finishing = useOAuthCompletion({
    provider: source,
    providerName: label,
    onChanged: refresh,
    complete: (code, state) => completeOAuth(source, code, state),
    setError,
  })
  useEffect(() => {
    if (!window.location.search.includes(source + '_code')) void refresh()
  }, [refresh, source])
  const run = async (action: 'sync' | 'connect' | 'disconnect') => {
    setBusy(true)
    setError(null)
    setMessage('')
    try {
      if (action === 'connect') {
        const { url } = await request('/auth/' + source + '/connect')
        if (session === auth.value.token) window.location.assign(url)
      } else if (action === 'disconnect') {
        await request('/auth/' + source + '/disconnect', 'POST')
        await refresh()
      } else {
        const result = await request('/sync/' + source, 'POST')
        setMessage(
          source === 'wahoo'
            ? 'Added ' + result.imported + ' activities. Unavailable files skipped: ' + result.skipped + '.'
            : 'Processed ' + result.imported + ' measurements.',
        )
      }
    } catch {
      setError('Could not finish. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div class="data-sources-page">
      <h1>{label}</h1>
      <p>
        {source === 'wahoo'
          ? 'Check the 10 most recent workouts for FIT files. Files over 1 MB and redirects are skipped.'
          : 'Sync the last 90 days of measurements, including weight, blood pressure and body composition.'}
      </p>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {status && !status.configured && (
        <p>This server needs {label} app credentials before you can connect.</p>
      )}
      {status?.configured && (
        <fieldset disabled={busy || finishing}>
          <legend>{status.connected ? 'Connected' : 'Disconnected'}</legend>
          {status.connected ? (
            <>
              <button type="button" onClick={() => void run('sync')}>
                Sync now
              </button>{' '}
              <button type="button" onClick={() => void run('disconnect')}>
                Disconnect
              </button>
            </>
          ) : (
            <button type="button" onClick={() => void run('connect')}>
              Connect {label}
            </button>
          )}
        </fieldset>
      )}
    </div>
  )
}
function devicePage(source: Provider) {
  const session = auth.value.token
  return session ? (
    <Device key={session} session={session} source={source} />
  ) : (
    <p>Sign in to manage this connection.</p>
  )
}
export const WithingsSource = () => devicePage('withings')
export const WahooSource = () => devicePage('wahoo')
