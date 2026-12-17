import { useQuery } from '@tanstack/react-query'
import { endOfDay, formatISO, startOfDay, subDays } from 'date-fns'

import { ActivityWatchStatus } from '../../components/ActivityWatchStatus'
import { ManualActivityWatchImport } from '../../components/ManualActivityWatchImport'
import { fetchProductivity } from '../../state/api'
import { auth } from '../../state/auth'
import './style.css'

const DATA_TYPES = ['App usage (mobile)', 'Per-app screen time', 'Productivity categories']

export function ActivityWatchAndroidSource() {
  const isLoggedIn = auth.value.token

  const end = endOfDay(new Date())
  const start7days = startOfDay(subDays(new Date(), 7))

  const productivityQuery = useQuery({
    enabled: !!isLoggedIn,
    queryFn: () => fetchProductivity(start7days, end),
    queryKey: ['productivity7days', formatISO(start7days, { representation: 'date' })],
    staleTime: 5 * 60 * 1000,
  })

  const awProductivity = (productivityQuery.data?.records ?? []).filter(
    (r) => r.source === 'activitywatch' && r.is_mobile,
  )
  const hasData = awProductivity.length > 0

  if (!isLoggedIn) {
    return (
      <div class="data-sources-page">
        <p>Please log in to view data source settings.</p>
      </div>
    )
  }

  return (
    <div class="data-sources-page">
      <div class="page-header">
        <h1>ActivityWatch (Android)</h1>
      </div>

      <div class="data-source-detail">
        <p class="source-description">
          <a href="https://activitywatch.net" target="_blank" rel="noopener noreferrer">
            ActivityWatch for Android
          </a>{' '}
          tracks which apps you use on your phone. You can import its JSON exports below. Automatic
          ActivityWatch sync requires a working local API; native phone usage is available separately in
          Aurboda’s Usage tab.
        </p>

        <div class="data-types-section">
          <h2>Data provided</h2>
          <div class="data-types-list">
            {DATA_TYPES.map((dt) => (
              <span key={dt} class="data-type-badge">
                {dt}
              </span>
            ))}
          </div>
        </div>

        <ActivityWatchStatus mobile={true} />

        <div class="links-row">
          <a
            href="https://github.com/ActivityWatch/aw-android/releases"
            target="_blank"
            rel="noopener noreferrer"
            class="external-link"
          >
            ActivityWatch for Android
          </a>
          <a
            href="https://github.com/monstercablecar/aurboda/releases/latest/download/aurboda.apk"
            class="external-link"
          >
            Download Aurboda APK
          </a>
        </div>

        {!hasData && (
          <div class="setup-instructions">
            <h3>Setup</h3>
            <ol>
              <li>
                Install{' '}
                <a
                  href="https://github.com/ActivityWatch/aw-android/releases"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  ActivityWatch for Android
                </a>{' '}
                from GitHub.
              </li>
              <li>Install the Aurboda Android app.</li>
              <li>
                For automatic sync, first verify that ActivityWatch exposes a working local API. An API key is
                optional and only applies if your build enables authentication. Otherwise use manual JSON
                import below or Aurboda’s native Usage tab.
              </li>
              <li>
                Initial sync imports all available history. Keep both apps allowed to run in the background.
                Use “Import all history again” to reconcile older changes.
              </li>
            </ol>
          </div>
        )}
      </div>

      <ManualActivityWatchImport />
      <section class="settings-section">
        <a href="/screentime-categories" class="manage-link">
          Manage screentime categories
        </a>
      </section>
    </div>
  )
}
