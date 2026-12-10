import type { PasswordResetRequestsResponse } from '@aurboda/api-spec'

import { useQuery } from '@tanstack/react-query'
import axios from 'axios'

import { API_URL } from '../../config'
import { auth } from '../../state/auth'
export function PasswordResetRequests() {
  const result = useQuery({
    queryKey: ['admin-password-reset-requests'],
    enabled: !!auth.value.is_admin,
    queryFn: async () =>
      (
        await axios.get<PasswordResetRequestsResponse>(`${API_URL}/admin/password-reset-requests`, {
          headers: { Authorization: `Bearer ${auth.value.token}` },
        })
      ).data,
  })
  if (!auth.value.is_admin) return <p>Administrator access required.</p>
  return (
    <div>
      <h1>Password reset requests</h1>
      <p>
        These addresses were submitted by visitors and do not prove account ownership. Verify the request
        before resetting a password. Requests are kept for 30 days.
      </p>
      {result.isPending ? (
        <p>Loading…</p>
      ) : result.isError ? (
        <p>Could not load requests.</p>
      ) : (
        <ul>
          {result.data.requests.map((request) => (
            <li key={request.email}>
              {request.email} — {new Date(request.requested_at).toLocaleString()}
            </li>
          ))}
        </ul>
      )}
      <a href="/admin/users">Manage users</a>
    </div>
  )
}
