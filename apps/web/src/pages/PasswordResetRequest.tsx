import axios from 'axios'
import { useState } from 'preact/hooks'

import { API_URL } from '../config'
import { apiErrorMessage } from '../state/api'
import './Login/style.css'
export function PasswordResetRequest() {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const submit = async (event: Event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await axios.post(`${API_URL}/account/password-reset/request`, { email: email.trim() })
      setMessage(response.data.message)
    } catch (err) {
      setError(apiErrorMessage(err, 'The request could not be sent. Try again later.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div class="login-page">
      <h1>Forgot password</h1>
      {message ? (
        <p role="status">{message}</p>
      ) : (
        <form class="login-form" onSubmit={submit}>
          <p>Enter your email address to ask the administrator for a password reset.</p>
          <label for="reset-email">Email</label>
          <input
            id="reset-email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            value={email}
            onInput={(e) => setEmail(e.currentTarget.value)}
          />
          {error && <p role="alert">{error}</p>}
          <button type="submit" disabled={busy}>
            {busy ? 'Sending…' : 'Request password reset'}
          </button>
        </form>
      )}
      <p>
        <a href="/login">Back to sign in</a>
      </p>
    </div>
  )
}
