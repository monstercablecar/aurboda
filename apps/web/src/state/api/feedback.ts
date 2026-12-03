import type {
  CreateFeedbackBody,
  FeedbackListQuery,
  FeedbackListResponse,
  FeedbackReceipt,
  FeedbackResponse,
  UpdateFeedbackBody,
} from '@aurboda/api-spec'

import axios from 'axios'

import { API_URL } from '../../config'
import { auth } from '../auth'

const headers = () => ({ Authorization: `Bearer ${auth.value.token}` })
export const sendFeedback = async (body: CreateFeedbackBody, files: File[]) => {
  const form = new FormData()
  for (const [key, value] of Object.entries(body)) form.append(key, value)
  for (const file of files) form.append('screenshots', file)
  return (await axios.post<FeedbackReceipt>(`${API_URL}/feedback`, form, { headers: headers() })).data
}
export const listFeedback = async (params: FeedbackListQuery, signal?: AbortSignal) =>
  (await axios.get<FeedbackListResponse>(`${API_URL}/feedback`, { params, headers: headers(), signal })).data
export const updateFeedback = async (id: string, body: UpdateFeedbackBody) =>
  (await axios.patch<FeedbackResponse>(`${API_URL}/feedback/${id}`, body, { headers: headers() })).data
export const feedbackImage = async (id: string, signal?: AbortSignal) =>
  (
    await axios.get<Blob>(`${API_URL}/feedback/screenshots/${id}`, {
      headers: headers(),
      responseType: 'blob',
      signal,
    })
  ).data
export const exportFeedback = async () =>
  (await axios.get<Blob>(`${API_URL}/feedback/export`, { headers: headers(), responseType: 'blob' })).data
export const feedbackError = (error: unknown, fallback: string): string =>
  axios.isAxiosError(error) && typeof error.response?.data?.error === 'string'
    ? error.response.data.error
    : fallback
export const feedbackAccessDenied = (error: unknown): boolean =>
  axios.isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0)
export const feedbackLabels = { bug: 'Bug report', feature: 'Feature request', general: 'General feedback' }
export const feedbackStatuses = { new: 'New', reviewing: 'Reviewing', resolved: 'Resolved' }
