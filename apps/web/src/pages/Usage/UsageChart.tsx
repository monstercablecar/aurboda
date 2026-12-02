import { usageChartRows, type UsageChartRow } from './history'

export function UsageChart({ rows, monthly }: { rows: UsageChartRow[]; monthly: boolean }) {
  const buckets = usageChartRows(rows, monthly)
  const max = Math.max(1, ...buckets.map((bucket) => bucket.total_sec))
  return (
    <section class="usage-card" aria-labelledby="usage-daily-heading">
      <div class="usage-section-heading">
        <h2 id="usage-daily-heading">{monthly ? 'Monthly screen time' : 'Daily screen time'}</h2>
        <span>{monthly ? 'Hours per month' : 'Hours per day'}</span>
      </div>
      {!buckets.some((b) => b.total_sec > 0) && <p>No usage recorded for this period.</p>}
      {monthly && (
        <p class="usage-history-note">Months with recorded usage. First and last months may be partial.</p>
      )}
      <div
        class={monthly ? 'usage-bars usage-bars-history' : 'usage-bars'}
        aria-label={monthly ? 'Monthly usage history' : 'Daily usage history'}
        role={monthly ? 'region' : undefined}
        tabIndex={monthly ? 0 : undefined}
      >
        {buckets.map((b) => {
          const date = b.start.toLocaleDateString(
            undefined,
            monthly ? { month: 'short', year: 'numeric' } : { month: 'short', day: 'numeric' },
          )
          return (
            <div class="usage-bar-row" key={b.start.toISOString()}>
              <time dateTime={b.start.toISOString()} title={b.start.toLocaleDateString()}>
                {date}
              </time>
              <meter min={0} max={max} value={b.total_sec} aria-label={`${date} screen time`}>
                {(b.total_sec / 3600).toFixed(1)} h
              </meter>
              <span class="usage-duration">{(b.total_sec / 3600).toFixed(1)} h</span>
            </div>
          )
        })}
      </div>
    </section>
  )
}
