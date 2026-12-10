import { useEffect, useRef, useState } from 'preact/hooks'

import { changeMyPassword, resetAdminUserPassword } from '../state/api/account-password'
import './PasswordForm.css'

const canSave = (password: string, repeat: string, proof: boolean) =>
  password.length > 0 && password.length <= 1024 && password === repeat && proof

export function PasswordForm({
  username,
  admin = false,
  onChanged,
}: {
  username: string
  admin?: boolean
  onChanged?: (signInRequired: boolean) => void
}) {
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const alive = useRef(true)
  useEffect(
    () => () => {
      alive.current = false
    },
    [],
  )
  const prefix = admin ? 'admin-reset' : 'account-password'
  const ready = canSave(password, repeat, admin ? confirmation === username : current.length > 0)

  const submit = async (event: SubmitEvent) => {
    event.preventDefault()
    if (!ready || status === 'saving') return
    setStatus('saving')
    const request = admin
      ? resetAdminUserPassword(username, { confirm_username: confirmation, new_password: password })
      : changeMyPassword({ current_password: current, new_password: password })
    setCurrent('')
    setPassword('')
    setRepeat('')
    setConfirmation('')
    try {
      const signInRequired = await request
      if (alive.current) {
        setStatus('saved')
        onChanged?.(signInRequired === true)
      }
    } catch {
      if (alive.current) setStatus('error')
    }
  }

  return (
    <form class="password-form" onSubmit={(event) => void submit(event)}>
      <p class="field-description">
        {admin
          ? `Set a temporary password for ${username}, including if they have lost access to their passkey. Give it to them privately. They must choose their own password after signing in before they can use the app.`
          : 'Enter your current password, including a starter password provided by an administrator, then choose your own.'}
      </p>
      <p class="field-description">
        Passkeys stay registered. App access is paused until the required password change is complete.
      </p>
      {admin ? (
        <div class="form-field">
          <label for={`${prefix}-username`}>Type {username} to confirm</label>
          <input
            id={`${prefix}-username`}
            autoComplete="off"
            value={confirmation}
            disabled={status === 'saving'}
            onInput={(event) => setConfirmation(event.currentTarget.value)}
            required
          />
        </div>
      ) : (
        <div class="form-field">
          <label for={`${prefix}-current`}>Current password</label>
          <input
            id={`${prefix}-current`}
            type="password"
            autoComplete="current-password"
            value={current}
            disabled={status === 'saving'}
            onInput={(event) => setCurrent(event.currentTarget.value)}
            required
          />
        </div>
      )}
      <div class="form-field">
        <label for={`${prefix}-new`}>New password</label>
        <input
          id={`${prefix}-new`}
          type="password"
          autoComplete="new-password"
          maxLength={1024}
          value={password}
          disabled={status === 'saving'}
          onInput={(event) => setPassword(event.currentTarget.value)}
          required
        />
      </div>
      <div class="form-field">
        <label for={`${prefix}-repeat`}>Confirm new password</label>
        <input
          id={`${prefix}-repeat`}
          type="password"
          autoComplete="new-password"
          maxLength={1024}
          value={repeat}
          disabled={status === 'saving'}
          onInput={(event) => setRepeat(event.currentTarget.value)}
          required
        />
      </div>
      <button type="submit" disabled={!ready || status === 'saving'}>
        {status === 'saving' ? 'Saving…' : admin ? 'Reset password' : 'Change password'}
      </button>
      {status === 'saved' && (
        <p role="status">{admin ? `Password reset for ${username}.` : 'Password changed.'}</p>
      )}
      {status === 'error' && (
        <p role="alert">
          {admin
            ? 'Password reset failed. Check the account and try again shortly.'
            : 'Could not change password. Check your current password and try again shortly.'}
        </p>
      )}
    </form>
  )
}
