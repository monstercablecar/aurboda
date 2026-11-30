import type { ConnectedGrant, ConnectedGrantsResponse } from '@aurboda/api-spec'

import axios from 'axios'
import { useEffect, useState } from 'preact/hooks'

import { API_URL } from '../config'
import { auth } from '../state/auth'
import { SettingsSection } from './SettingsSection'

export function ConnectedApps() {
  const [grants, setGrants] = useState<ConnectedGrant[]>([])
  const [error, setError] = useState('')
  const [loadedToken, setLoadedToken] = useState<string | undefined>()
  const token = auth.value.token
  useEffect(() => {
    let active = true
    setError('')
    void axios
      .get<ConnectedGrantsResponse>(`${API_URL}/auth/connections`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      .then((result) => {
        if (active && auth.value.token === token) {
          setLoadedToken(token)
          setGrants(result.data.data)
        }
      })
      .catch(() => {
        if (active && auth.value.token === token) setError('Could not load connected apps.')
      })
    return () => {
      active = false
    }
  }, [token])
  const revoke = async (id: string) => {
    if (auth.value.token !== token) return
    try {
      await axios.delete(`${API_URL}/auth/connections/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (auth.value.token === token) {
        setGrants((items) =>
          items.map((item) => (item.id === id ? { ...item, revoked_at: new Date().toISOString() } : item)),
        )
      }
    } catch {
      if (auth.value.token === token) setError('Could not revoke this connection. Please try again.')
    }
  }
  const visibleGrants = loadedToken === token ? grants : []
  return (
    <SettingsSection title="Connected apps">
      <p>
        These MCP clients can access and change your private data, including Journal entries. Names are
        supplied by each client. Revoking a connection stops its access and refresh tokens.
      </p>
      {error && <p role="alert">{error}</p>}
      {!visibleGrants.length && !error && <p>No connected apps.</p>}
      {visibleGrants.map((grant) => (
        <div key={grant.id}>
          <strong>{grant.client_name}</strong>
          <p>{grant.client_id}</p>
          <p>Connected {new Date(grant.created_at).toLocaleDateString()}</p>
          {grant.revoked_at ? (
            <p>Revoked</p>
          ) : (
            <button onClick={() => void revoke(grant.id)}>Revoke access</button>
          )}
        </div>
      ))}
    </SettingsSection>
  )
}
