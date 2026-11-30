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
  return (
    <main class="usage-page">
      <h1>Usage</h1>
      <p>App usage across your devices. Overlapping activity counts once in total screen time.</p>
      <p>To collect this phone’s usage, open the Aurboda Android app’s Usage tab and grant Usage Access.</p>
      <label>
        Show{' '}
        <select value={days} onChange={(e) => setDays(Number(e.currentTarget.value))}>
          <option value={7}>7 days</option>
          <option value={30}>30 days</option>
        </select>
      </label>
      <button onClick={() => void usage.refetch()}>Refresh</button>
      {usage.isPending && <p>Loading usage…</p>}
      {usage.isError && <p role="alert">Usage could not be loaded. Check your connection and try Refresh.</p>}
      {usage.data && (
        <>
          <h2>Daily screen time</h2>
          {!buckets.some((b) => b.total_sec > 0) && <p>No usage recorded for this period.</p>}
          <div class="usage-bars" aria-label="Daily screen time">
            {buckets.map((b) => (
              <div class="usage-bar-row" key={b.start.toISOString()}>
                <span>{b.start.toLocaleDateString()}</span>
                <meter min={0} max={max} value={b.total_sec} />
                <span>{(b.total_sec / 3600).toFixed(1)} h</span>
              </div>
            ))}
          </div>
          <h2>Most used apps</h2>
          <ul>
            {usage.data.apps?.items.map((app) => (
              <li key={app.name}>
                {app.name}: {app.hours.toFixed(1)} h
              </li>
            ))}
          </ul>
          <h2>Native Android collection</h2>
          {usage.data.devices.length === 0 ? (
            <p>No native Android sessions received yet.</p>
          ) : (
            usage.data.devices.map((device) => (
              <p key={device.device_id}>
                Device {device.device_id.slice(0, 8)} · {device.sessions_total.toLocaleString()} sessions ·{' '}
                {device.earliest ? new Date(device.earliest).toLocaleDateString() : 'Unknown start'} to{' '}
                {device.latest ? new Date(device.latest).toLocaleString() : 'Unknown end'} · Last received{' '}
                {device.last_received ? new Date(device.last_received).toLocaleString() : 'Never'}
              </p>
            ))
          )}
        </>
      )}
      <p>
        <a href="/timeline">View usage in Timeline</a> ·{' '}
        <a href="/screentime-categories">Manage app categories</a> ·{' '}
        <a href="/data-sources/activitywatch-android">ActivityWatch and manual import</a>
      </p>
      <p>
        Uncategorized apps appear in screen-time totals. Assign categories to create category activities in
        Timeline. Android’s retained history may be incomplete.
      </p>
    </main>
  )
}
