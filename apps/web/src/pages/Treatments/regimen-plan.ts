import type { TodayResponse } from '@aurboda/api-spec'

import { fetchPharmacologyToday } from '../../state/api'

export const regimenPlanQuery = (date: string, timezone: string) => ({
  queryFn: () => fetchPharmacologyToday({ date, timezone }),
  queryKey: ['pharmacology', 'today', date, timezone],
})

export const regimenWasScheduled = (
  regimen: TodayResponse['data']['due_regimens'][number]['regimen'],
  date: string,
  timezone: string,
): boolean => {
  if (regimen.start_date && regimen.start_date <= date) return true
  const createdDay = new Intl.DateTimeFormat('en-CA', {
    timeZone: regimen.reminder?.timezone ?? timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(regimen.created_at))
  return createdDay <= date
}
