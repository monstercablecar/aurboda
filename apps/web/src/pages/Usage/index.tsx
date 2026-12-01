import type { AndroidUsageStatusResponse } from '@aurboda/api-spec'

import { useQuery } from '@tanstack/react-query'
import axios from 'axios'
import { startOfDay, subDays } from 'date-fns'
import { useState } from 'preact/hooks'

import { API_URL } from '../../config'
import { fetchScreentimeBucketed, fetchTopApps } from '../../state/api/productivity'
import { auth } from '../../state/auth'
import './style.css'

export function Usage() {
  const [days, setDays] = useState(7)
  const token = auth.value.token
  const user = auth.value.user
  const end = new Date()
  const start = startOfDay(subDays(end, days - 1))
  const usage = useQuery({
    queryKey: ['usage-page', user, days, start.toISOString()],
    enabled: !!token,
    queryFn: async () => {
      const [buckets, apps, status] = await Promise.all([
        fetchScreentimeBucketed(start, end, '1d', Intl.DateTimeFormat().resolvedOptions().timeZone),
        fetchTopApps({ start: start.toISOString(), end: end.toISOString(), limit: 10 }),
        axios.get<AndroidUsageStatusResponse>(`${API_URL}/sync/android-usage/status`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ])
      return { buckets, apps, devices: status.data.devices }
    },
  })
  if (!token) return <p>Please sign in to see usage.</p>
  const buckets = usage.data?.buckets ?? []
  const max = Math.max(1, ...buckets.map((b) => b.total_sec))
  const apps = usage.data?.apps?.items ?? []
  const maxAppHours = Math.max(1, ...apps.map((app) => app.hours))
  return (
    <div class="usage-page">
      <header class="usage-header">
        <div>
          <h1>Usage</h1>
          <p>App usage across your devices. Overlapping activity counts once in total screen time.</p>
        </div>
        <div class="usage-controls">
          <label for="usage-period">Show</label>
          <select id="usage-period" value={days} onChange={(e) => setDays(Number(e.currentTarget.value))}>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
          </select>
          <button onClick={() => void usage.refetch()} disabled={usage.isFetching}>
            {usage.isFetching ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>
      {usage.isPending && <p role="status">Loading usage…</p>}
      {usage.isError && <p role="alert">Usage could not be loaded. Check your connection and try Refresh.</p>}
      {usage.data && (
        <div class="usage-overview">
          <section class="usage-card" aria-labelledby="usage-daily-heading">
            <div class="usage-section-heading">
              <h2 id="usage-daily-heading">Daily screen time</h2>
              <span>Hours per day</span>
            </div>
            {!buckets.some((b) => b.total_sec > 0) && <p>No usage recorded for this period.</p>}
            <div class="usage-bars" aria-label="Daily screen time">
              {buckets.map((b) => {
                const date = b.start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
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
          <section class="usage-card" aria-labelledby="usage-apps-heading">
            <div class="usage-section-heading">
              <h2 id="usage-apps-heading">Most used apps</h2>
              <span>Top {apps.length}</span>
            </div>
            <p class="usage-card-note">App totals can overlap across devices.</p>
            {apps.length === 0 ? (
              <p>No app usage recorded for this period.</p>
            ) : (
              <ol class="usage-app-list">
                {apps.map((app, index) => (
                  <li class="usage-app-row" key={app.name}>
                    <span class="usage-app-rank" aria-hidden="true">
                      {index + 1}
                    </span>
                    <div class="usage-app-detail">
                      <div class="usage-app-label">
                        <span class="usage-app-name" title={app.name}>
                          {app.display_name ?? app.name}
                        </span>
                        <span class="usage-duration">{app.hours.toFixed(1)} h</span>
                      </div>
                      <div class="usage-app-track" aria-hidden="true">
                        <span style={{ width: `${Math.max(0, (app.hours / maxAppHours) * 100)}%` }} />
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}
      <section class="usage-card usage-collection" aria-labelledby="usage-collection-heading">
        <h2 id="usage-collection-heading">Android collection</h2>
        <p class="usage-card-note">
          To collect this phone’s usage, open the Aurboda Android app’s Usage tab and grant Usage Access.
        </p>
        {usage.data &&
          (usage.data.devices.length === 0 ? (
            <p>No native Android sessions received yet.</p>
          ) : (
            <ul class="usage-device-list">
              {usage.data.devices.map((device) => (
                <li key={device.device_id}>
                  <div class="usage-device-heading">
                    <strong>Device {device.device_id.slice(0, 8)}</strong>
                    <span>{device.sessions_total.toLocaleString()} sessions</span>
                  </div>
                  <dl class="usage-device-details">
                    <div>
                      <dt>Recorded coverage</dt>
                      <dd>
                        {device.earliest ? new Date(device.earliest).toLocaleDateString() : 'Unknown start'}{' '}
                        to {device.latest ? new Date(device.latest).toLocaleString() : 'Unknown end'}
                      </dd>
                    </div>
                    <div>
                      <dt>Last received</dt>
                      <dd>
                        {device.last_received ? new Date(device.last_received).toLocaleString() : 'Never'}
                      </dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>
          ))}
      </section>
      <footer class="usage-footer">
        <nav aria-label="Usage tools">
          <a href="/timeline">View usage in Timeline</a>
          <a href="/screentime-categories">Manage app categories</a>
          <a href="/data-sources/activitywatch-android">ActivityWatch and manual import</a>
        </nav>
        <p>
          Uncategorized apps appear in screen-time totals. Assign categories to create category activities in
          Timeline. Android’s retained history may be incomplete.
        </p>
      </footer>
    </div>
  )
}
