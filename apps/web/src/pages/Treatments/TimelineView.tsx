import { useMemo, useState } from 'preact/hooks'

import {
  pharmacologyErrorMessage,
  voidAdministration,
  voidAssessment,
  voidContextEvent,
} from '../../state/api'
import { AdministrationCorrectionButton } from './AdministrationCorrection'
import {
  actualVsScheduledLabel,
  groupTimelineByDay,
  type PharmacologyTimelineEntry,
  treatmentStageLabel,
} from './model'

type TimelineType = PharmacologyTimelineEntry['type']

const entryTitle = (entry: PharmacologyTimelineEntry, substanceNames: Map<string, string>): string => {
  switch (entry.type) {
    case 'administration':
      return substanceNames.get(entry.data.substance_id) ?? 'Administration'
    case 'treatment':
      return entry.data.treatment_type.display_name
    case 'assessment':
      return `Assessment · ${entry.data.stage ? treatmentStageLabel(entry.data.stage) : 'check-in'}`
    case 'context':
      return entry.data.event_type.display_name
  }
}

const entryDetail = (entry: PharmacologyTimelineEntry): string => {
  switch (entry.type) {
    case 'administration':
      return `${entry.data.dose ?? '—'} ${entry.data.dose_unit ?? ''} · ${entry.data.status === 'entered_in_error' ? 'Logged by mistake' : treatmentStageLabel(entry.data.status)}`
    case 'treatment':
      return treatmentStageLabel(entry.data.status)
    case 'assessment':
      return `${entry.data.responses.length} response${entry.data.responses.length === 1 ? '' : 's'}`
    case 'context':
      return entry.data.intensity == null ? 'Context event' : `Intensity ${entry.data.intensity}`
  }
}

export function TimelineView({
  entries,
  notify,
  onRefresh,
  substanceNames,
}: {
  entries: PharmacologyTimelineEntry[]
  notify: (message: string, tone?: 'success' | 'error') => void
  onRefresh: () => Promise<unknown>
  substanceNames: Map<string, string>
}) {
  const [filters, setFilters] = useState<Set<TimelineType>>(
    () => new Set(['administration', 'assessment', 'context', 'treatment']),
  )
  const visible = useMemo(() => entries.filter((entry) => filters.has(entry.type)), [entries, filters])

  const toggleFilter = (type: TimelineType) =>
    setFilters((current) => {
      const next = new Set(current)
      if (next.has(type)) next.delete(type)
      else next.add(type)
      return next
    })

  const voidEntry = async (entry: PharmacologyTimelineEntry) => {
    if (
      !window.confirm(
        `Void this ${entry.type}? It will remain in correction history but disappear from the active journal.`,
      )
    ) {
      return
    }
    try {
      if (entry.type === 'administration') await voidAdministration(entry.data.id)
      else if (entry.type === 'assessment') await voidAssessment(entry.data.id)
      else if (entry.type === 'context') await voidContextEvent(entry.data.id)
      else return
      notify(`${treatmentStageLabel(entry.type)} voided.`)
      await onRefresh()
    } catch (error) {
      notify(pharmacologyErrorMessage(error), 'error')
    }
  }

  return (
    <section class="timeline-section" aria-labelledby="timeline-heading">
      <div class="section-heading timeline-heading-row">
        <div>
          <h2 id="timeline-heading">Timeline</h2>
          <p>Scheduled times and observed times remain distinct.</p>
        </div>
        <div class="filter-chips" aria-label="Timeline filters">
          {(['administration', 'treatment', 'assessment', 'context'] as const).map((type) => (
            <button
              class={filters.has(type) ? 'choice-chip selected' : 'choice-chip'}
              key={type}
              type="button"
              aria-pressed={filters.has(type)}
              onClick={() => toggleFilter(type)}
            >
              {treatmentStageLabel(type)}
            </button>
          ))}
        </div>
      </div>
      {visible.length === 0 ? (
        <div class="empty-state">No journal entries match these filters.</div>
      ) : (
        <div class="timeline-days">
          {groupTimelineByDay(visible).map(([day, dayEntries]) => (
            <section class="timeline-day" key={day}>
              <h3>{day}</h3>
              <div class="timeline-list">
                {dayEntries.map((entry) => (
                  <article
                    class={`timeline-entry timeline-${entry.type}`}
                    key={`${entry.type}:${entry.data.id}`}
                  >
                    <time dateTime={entry.at}>
                      {new Date(entry.at).toLocaleTimeString([], { timeStyle: 'short' })}
                    </time>
                    <span class="timeline-marker" aria-hidden="true" />
                    <div class="timeline-content">
                      <div class="timeline-entry-heading">
                        <div>
                          <p class="treatments-kicker">{treatmentStageLabel(entry.type)}</p>
                          <h4>{entryTitle(entry, substanceNames)}</h4>
                        </div>
                        <span>{entryDetail(entry)}</span>
                      </div>
                      {entry.type === 'administration' && (
                        <p>
                          {actualVsScheduledLabel(entry.data.administered_at, entry.data.scheduled_at)}
                          {entry.data.status !== 'entered_in_error' &&
                            entry.data.updated_at !== entry.data.created_at &&
                            ' · Corrected'}
                        </p>
                      )}
                      {entry.type === 'treatment' && entry.data.planned_at && (
                        <p>
                          Planned {new Date(entry.data.planned_at).toLocaleString()}
                          {entry.data.actual_start &&
                            ` · started ${new Date(entry.data.actual_start).toLocaleString()}`}
                        </p>
                      )}
                      {(entry.type === 'administration' ||
                        entry.type === 'assessment' ||
                        entry.type === 'context') && (
                        <div class="row-actions">
                          {entry.type === 'administration' && (
                            <AdministrationCorrectionButton
                              administration={entry.data}
                              notify={notify}
                              onRefresh={onRefresh}
                              substanceNames={substanceNames}
                            />
                          )}
                          <button class="danger-link" type="button" onClick={() => void voidEntry(entry)}>
                            Void
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </section>
  )
}
