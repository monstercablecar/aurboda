import { useQuery } from '@tanstack/react-query'

import { fetchWeather } from '../../state/api/weather'
import { currentSessionGeneration } from '../../state/sessionBoundary'
import { weatherLine } from '../EntityDetail/weatherLine'

export const JournalWeather = ({ occurredAt }: { occurredAt: string }) => {
  const { data } = useQuery({
    queryFn: ({ signal }) => {
      const time = new Date(occurredAt)
      return fetchWeather({ start: time, end: time }, signal)
    },
    queryKey: ['journal-weather', currentSessionGeneration(), occurredAt],
    retry: false,
    staleTime: 5 * 60_000,
  })
  const line = data ? weatherLine(data) : ''
  return line ? (
    <p class="muted" aria-label="Weather at entry time">
      {line}
    </p>
  ) : null
}
