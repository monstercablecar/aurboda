import { useQuery } from '@tanstack/react-query'

import { fetchSleepComparison } from '../../state/api/sleep-comparison'
import { auth } from '../../state/auth'
export const sourceLabel = (key: string) =>
  ({
    'health_connect:com.fitbit.FitbitMobile': 'Fitbit via Health Connect',
    'health_connect:com.urbandroid.sleep': 'Sleep as Android via Health Connect',
    aurboda: 'Manual correction / entry',
    manual: 'Manual entry',
    garmin: 'Garmin',
    oura: 'Oura',
  })[key] ?? key
const minutes = (v: number | null) => (v === null ? 'Unknown' : `${Math.round(v)} min`)
export function SourceComparison() {
  const query = useQuery({
    queryKey: ['sleepComparison', auth.value.user],
    queryFn: () =>
      fetchSleepComparison(new Date(Date.now() - 30 * 86400000).toISOString(), new Date().toISOString()),
  })
  const days = new Map<string, { minutes: number; unknown: number; blocks: number; sources: Set<string> }>()
  for (const o of query.data?.observations ?? []) {
    if (!o.included || !o.end_time) continue
    const day = new Intl.DateTimeFormat('en-CA').format(new Date(o.end_time))
    const total = days.get(day) ?? { minutes: 0, unknown: 0, blocks: 0, sources: new Set<string>() }
    total.minutes += o.total_sleep_minutes ?? 0
    total.unknown += o.total_sleep_minutes === null ? 1 : 0
    total.blocks++
    total.sources.add(sourceLabel(o.source_key))
    days.set(day, total)
  }
  return (
    <section class="sleep-section">
      <h2>Compare sleep sources</h2>
      <p>
        One source contributes to each overlapping session. Separate blocks and naps remain separate. Unknown
        gaps are not counted as sleep. <a href="/data-sources">Choose sources</a>.
      </p>
      {days.size > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table>
            <caption>Canonical sleep by wake date (local time)</caption>
            <thead>
              <tr>
                <th>Date</th>
                <th>Estimated asleep</th>
                <th>Blocks</th>
                <th>Contributing sources</th>
              </tr>
            </thead>
            <tbody>
              {[...days]
                .sort(([a], [b]) => b.localeCompare(a))
                .map(([day, total]) => (
                  <tr key={day}>
                    <td>{day}</td>
                    <td>
                      {total.unknown === total.blocks ? 'Unknown' : minutes(total.minutes)}
                      {total.unknown > 0 && total.unknown < total.blocks ? ' (partial)' : ''}
                    </td>
                    <td>{total.blocks}</td>
                    <td>{[...total.sources].join(', ')}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
      {query.isLoading && <p>Loading sleep observations…</p>}
      {query.isError && <p role="alert">Could not load sleep comparison.</p>}
      {query.data?.observations
        .toSorted((a, b) => b.start_time.localeCompare(a.start_time))
        .map((o) => (
          <details key={o.id}>
            <summary>
              {new Date(o.start_time).toLocaleString()} · {sourceLabel(o.source_key)} ·{' '}
              {minutes(o.total_sleep_minutes)} · {o.included ? 'Included' : 'Excluded'}
              {o.meaningful_disagreement ? ' · Disagreement' : ''}
            </summary>
            <p>
              {o.included
                ? 'Contributes to canonical sleep.'
                : o.reason === 'competing_observation'
                  ? 'Competing estimate withheld in full; its uncovered tails are not assumed to be extra sleep'
                  : o.reason.replaceAll('_', ' ')}
              . Session span: {minutes(o.time_in_bed_minutes)}. Recorded awake: {minutes(o.awake_minutes)}.
              Unclassified intervals: {minutes(o.unknown_minutes)}.
            </p>
            <p>
              {new Date(o.start_time).toLocaleString()} –{' '}
              {o.end_time && new Date(o.end_time).toLocaleString()}. {o.activity_type === 'nap' ? 'Nap.' : ''}{' '}
              <a href={`/detail/activity/${encodeURIComponent(o.id)}`}>Original record / correct</a>
            </p>
            {o.conflicts_with.map((id) => {
              const other = query.data?.observations.find((entry) => entry.id === id)
              if (!other?.end_time || !o.end_time) return null
              const overlapStart = new Date(Math.max(Date.parse(o.start_time), Date.parse(other.start_time)))
              const overlapEnd = new Date(Math.min(Date.parse(o.end_time), Date.parse(other.end_time)))
              return (
                <p key={id}>
                  Overlaps {sourceLabel(other.source_key)}: {overlapStart.toLocaleString()} –{' '}
                  {overlapEnd.toLocaleString()}. See that source's awake and asleep timeline.
                </p>
              )
            })}
            <div
              style={{ position: 'relative', height: '20px', background: '#e5e7eb' }}
              aria-label="Source stage timeline"
            >
              {o.stages.map((s, i) => (
                <span
                  key={i}
                  title={`${new Date(s.start_time).toLocaleTimeString()}–${new Date(s.end_time).toLocaleTimeString()}: ${{ 1: 'Awake', 2: 'Asleep / stage uncertain', 4: 'Light', 5: 'Deep', 6: 'REM' }[s.stage] ?? 'Unknown'}`}
                  style={{
                    position: 'absolute',
                    height: '100%',
                    left: `${(100 * (Date.parse(s.start_time) - Date.parse(o.start_time))) / (Date.parse(o.end_time!) - Date.parse(o.start_time))}%`,
                    width: `${(100 * (Date.parse(s.end_time) - Date.parse(s.start_time))) / (Date.parse(o.end_time!) - Date.parse(o.start_time))}%`,
                    background:
                      { 1: '#d97706', 2: '#64748b', 4: '#60a5fa', 5: '#1d4ed8', 6: '#a855f7' }[s.stage] ??
                      '#999',
                  }}
                />
              ))}
            </div>
            <p>
              Awake: amber · Light: light blue · Deep: dark blue · REM: purple · Unclassified sleep stage:
              grey. Gaps are reported above.
            </p>
          </details>
        ))}
    </section>
  )
}
