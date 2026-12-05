import type { PasswordChangeRequiredResponse } from '@aurboda/api-spec'

import type { SessionIdentity } from '../auth.ts'

export const PASSWORD_CHANGE_REQUIRED: PasswordChangeRequiredResponse = {
  success: false,
  code: 'password_change_required',
  password_change_required: true,
  error: 'Change your password in the web app before continuing.',
}

export const isPasswordChangeRequest = (method: string, path: string) =>
  path === '/account/password' && (method === 'GET' || method === 'PUT')

export const passwordSessionRefusal = (
  session: SessionIdentity,
  resetId: string | null,
  method: string,
  path: string,
): 'invalid' | 'required' | null => {
  if (session.purpose === 'password_change' && (!resetId || resetId !== session.reset_id)) return 'invalid'
  if (resetId && !isPasswordChangeRequest(method, path)) return 'required'
  return null
}
