import type { SleepComparisonResponse } from '@aurboda/api-spec'

import axios from 'axios'

import { API_URL } from '../../config'
import { auth } from '../auth'
export async function fetchSleepComparison(start: string, end: string) {
  const response = await axios.get<SleepComparisonResponse>(`${API_URL}/sleep/comparison`, {
    params: { start, end },
    headers: { Authorization: `Bearer ${auth.value.token}` },
  })
  return response.data.data
}
