import type {
  AdminResetPasswordBody,
  BaseResponse,
  ChangeAccountPasswordBody,
  PasswordStatusResponse,
  PasswordChangeResponse,
} from '@aurboda/api-spec'

import axios from 'axios'

import { API_URL } from '../../config'
import { auth } from '../auth'

export const resetAdminUserPassword = async (
  username: string,
  body: AdminResetPasswordBody,
): Promise<void> => {
  const response = await axios.post<BaseResponse>(
    `${API_URL}/admin/users/${encodeURIComponent(username)}/password`,
    body,
    {
      headers: { Authorization: `Bearer ${auth.value.token}` },
    },
  )
  if (!response.data.success) throw new Error('Password reset failed')
}

export const fetchPasswordStatus = async (): Promise<boolean> => {
  const response = await axios.get<PasswordStatusResponse>(`${API_URL}/account/password`, {
    headers: { Authorization: `Bearer ${auth.value.token}` },
  })
  if (!response.data.success) throw new Error('Could not check password status')
  return response.data.password_change_required
}

export const changeMyPassword = async (body: ChangeAccountPasswordBody): Promise<boolean> => {
  const response = await axios.put<PasswordChangeResponse>(`${API_URL}/account/password`, body, {
    headers: { Authorization: `Bearer ${auth.value.token}` },
  })
  if (!response.data.success) throw new Error('Password change failed')
  return response.data.sign_in_required === true
}
