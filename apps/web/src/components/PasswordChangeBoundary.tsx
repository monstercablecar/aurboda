import type { ComponentChildren } from 'preact'

import { useQuery } from '@tanstack/react-query'
import { useLocation } from 'preact-iso'
import { useEffect } from 'preact/hooks'

import { fetchPasswordStatus } from '../state/api/account-password'
import { auth, logout } from '../state/auth'
import { passwordChangeRequired } from '../state/passwordChange'
import { PasswordForm } from './PasswordForm'

export function PasswordChangeBoundary({ children }: { children: ComponentChildren }) {
  const { path, route } = useLocation()
  const signedIn = !!auth.value.token
  const status = useQuery({
    queryKey: ['accountPasswordStatus'],
    queryFn: fetchPasswordStatus,
    enabled: signedIn,
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
  })
  const required = passwordChangeRequired.value || status.data === true
  useEffect(() => {
    if (signedIn && required && path !== '/change-password') route('/change-password', true)
    if (signedIn && !required && status.data === false && path === '/change-password') route('/', true)
  }, [signedIn, required, path, status.data])

  if (!signedIn) return <>{children}</>
  if (required) {
    return (
      <main class="settings-page">
        <h1>Choose your own password</h1>
        <p>An administrator reset your password. You must replace it before continuing.</p>
        <p>Use the temporary password as your current password, even if you signed in with a passkey.</p>
        <PasswordForm
          username={auth.value.user ?? ''}
          onChanged={() => {
            logout()
            route('/login?password_changed=1', true)
          }}
        />
        <p>
          After saving, sign in again with your new password. In the Android app, also sign out and sign back
          in if it asks.
        </p>
        <button
          type="button"
          onClick={() => {
            logout()
            route('/login', true)
          }}
        >
          Sign out
        </button>
      </main>
    )
  }
  if (status.isPending) {
    return (
      <main>
        <p role="status">Checking account access…</p>
      </main>
    )
  }
  if (status.error) {
    return (
      <main>
        <h1>Check account access</h1>
        <p>We could not verify your password status. Retry, or sign out and sign in again.</p>
        <button type="button" onClick={() => void status.refetch()}>
          Retry
        </button>
        <button
          type="button"
          onClick={() => {
            logout()
            route('/login', true)
          }}
        >
          Sign out
        </button>
      </main>
    )
  }
  return <>{children}</>
}
