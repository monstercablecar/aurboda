import type { SleepSourcePreferences } from '@aurboda/api-spec'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'preact/hooks'

import { updateUserSettings } from '../../state/api/settings'
import { fetchSleepComparison } from '../../state/api/sleep-comparison'
import { auth } from '../../state/auth'
import { sourceLabel } from '../Sleep/SourceComparison'
export function SleepSources() {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['sleepSourcePreferences', auth.value.user],
    queryFn: () =>
      fetchSleepComparison(new Date(Date.now() - 30 * 86400000).toISOString(), new Date().toISOString()),
  })
  const [draft, setDraft] = useState<SleepSourcePreferences | null>(null)
  const [status, setStatus] = useState('')
  const prefs = draft ?? query.data?.preferences
  if (!prefs) {
    return <p>{query.isError ? 'Could not load sleep preferences.' : 'Loading sleep preferences…'}</p>
  }
  const sources = query.data?.sources.filter((s) => !['aurboda', 'manual'].includes(s)) ?? []
  const change = (patch: Partial<SleepSourcePreferences>) => setDraft({ ...prefs, ...patch })
  const save = async () => {
    try {
      await updateUserSettings({ sleep_sources: prefs })
      setStatus('Sleep source preferences saved.')
      await client.invalidateQueries()
    } catch {
      setStatus('Could not save sleep source preferences.')
    }
  }
  return (
    <section class="source-card">
      <h2>Sleep interpretation</h2>
      <p>
        Automatic uses a stable source order, not a claim of device accuracy. Manual corrections take
        priority. Fallback sources add only separate, nonoverlapping sessions. Original records are kept.
      </p>
      <label>
        Primary source{' '}
        <select
          value={prefs.source_order[0] ?? ''}
          onChange={(e) =>
            change({
              source_order: e.currentTarget.value
                ? [e.currentTarget.value, ...prefs.source_order.filter((s) => s !== e.currentTarget.value)]
                : [],
            })
          }
        >
          <option value="">Automatic</option>
          {sources.map((s) => (
            <option key={s} value={s}>
              {sourceLabel(s)}
            </option>
          ))}
        </select>
      </label>
      {prefs.source_order.length > 0 && (
        <>
          <p>Fallback order (after primary):</p>
          <ol>
            {prefs.source_order.slice(1).map((s, i) => (
              <li key={s}>
                {sourceLabel(s)}{' '}
                <button
                  type="button"
                  onClick={() => change({ source_order: prefs.source_order.filter((x) => x !== s) })}
                >
                  Remove
                </button>
                {i > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...prefs.source_order]
                      ;[next[i], next[i + 1]] = [next[i + 1], next[i]]
                      change({ source_order: next })
                    }}
                  >
                    Move earlier
                  </button>
                )}
              </li>
            ))}
          </ol>
          <select
            aria-label="Add fallback source"
            value=""
            onChange={(e) => {
              if (e.currentTarget.value) {
                change({ source_order: [...prefs.source_order, e.currentTarget.value] })
              }
            }}
          >
            <option value="">Add fallback…</option>
            {sources
              .filter((s) => !prefs.source_order.includes(s))
              .map((s) => (
                <option key={s} value={s}>
                  {sourceLabel(s)}
                </option>
              ))}
          </select>
        </>
      )}
      <label>
        <input
          type="checkbox"
          checked={prefs.allow_unlisted_fallback}
          onChange={(e) => change({ allow_unlisted_fallback: e.currentTarget.checked })}
        />{' '}
        Allow other sources for separate sleep blocks
      </label>
      <fieldset>
        <legend>Exclude from derived sleep analytics</legend>
        {sources.map((s) => (
          <label key={s}>
            <input
              type="checkbox"
              checked={prefs.excluded_sources.includes(s)}
              onChange={(e) =>
                change({
                  excluded_sources: e.currentTarget.checked
                    ? [...prefs.excluded_sources, s]
                    : prefs.excluded_sources.filter((x) => x !== s),
                })
              }
            />
            {sourceLabel(s)}
          </label>
        ))}
      </fieldset>
      <label>
        Flag differences above{' '}
        <input
          type="number"
          min="0"
          max="240"
          value={prefs.disagreement_minutes}
          onChange={(e) => change({ disagreement_minutes: Number(e.currentTarget.value) })}
        />{' '}
        minutes
      </label>
      <p>
        This tolerance flags differences in sleep duration or session boundaries; it does not decide which
        records are duplicates.
      </p>
      <button type="button" onClick={save}>
        Save sleep preferences
      </button>
      <p role="status">{status}</p>
    </section>
  )
}
