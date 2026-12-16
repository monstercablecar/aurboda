import type { TodayResponse } from '@aurboda/api-spec'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { subDays } from 'date-fns'
import { useState } from 'preact/hooks'

import { confirmRegimen, pharmacologyErrorMessage } from '../../state/api'
import { currentSessionGeneration } from '../../state/sessionBoundary'
import { newId } from '../../utils/uuid'
import {
  localDateKey,
  regimenDefaultTime,
  sharedRegimenScheduledAt,
  stableActionKey,
  treatmentUrl,
} from './model'
import { regimenPlanQuery, regimenWasScheduled } from './regimen-plan'
import './YesterdayRegimens.css'

type DueRegimen = TodayResponse['data']['due_regimens'][number]

function YesterdayRegimen({ date, due, timezone }: { date: string; due: DueRegimen; timezone: string }) {
  const queryClient = useQueryClient()
  const { regimen, incomplete_item_ids: incomplete } = due
  const [idempotencyKey] = useState(() => stableActionKey(`regimen-missed:${regimen.id}`, newId))
  const missed = useMutation({
    mutationFn: async (session: number) => {
      // Check for outcomes recorded in another tab or device before saving a missed dose.
      const plan = await queryClient.fetchQuery({ ...regimenPlanQuery(date, timezone), staleTime: 0 })
      if (session !== currentSessionGeneration()) return
      const current = plan.due_regimens.find((entry) => entry.regimen.id === regimen.id)
      if (!current || !regimenWasScheduled(current.regimen, date, timezone)) return
      const items = current.regimen.items.filter(
        (item) => incomplete.includes(item.id) && current.incomplete_item_ids.includes(item.id),
      )
      if (items.length === 0) return
      const scheduledAt = sharedRegimenScheduledAt(items)
      await confirmRegimen(regimen.id, {
        administered_at: regimenDefaultTime(
          date,
          current.regimen.reminder?.timezone ?? timezone,
          scheduledAt,
        ),
        idempotency_key: idempotencyKey,
        items: items.map((item) => ({ item_id: item.id, side_effects: [], status: 'skipped' })),
        occurrence_date: date,
        scheduled_at: scheduledAt,
        timezone,
      })
    },
    onSuccess: (_result, session) => {
      if (session === currentSessionGeneration()) {
        return queryClient.invalidateQueries({ queryKey: ['pharmacology'] })
      }
    },
  })

  return (
    <aside class="yesterday-regimen" aria-label={`Yesterday’s regimen: ${regimen.name}`}>
      <div>
        <p>Did you take this yesterday?</p>
        <strong>{regimen.name}</strong>
        {incomplete.length < regimen.items.length && (
          <span class="yesterday-regimen-count"> · {incomplete.length} unrecorded</span>
        )}
      </div>
      <div class="yesterday-regimen-actions">
        <a
          class="btn-primary"
          href={treatmentUrl({}, { view: 'today', action: 'confirm-yesterday', regimen: regimen.id, date })}
        >
          Log dose
        </a>
        <button
          class="btn-secondary"
          type="button"
          disabled={missed.isPending}
          onClick={() => missed.mutate(currentSessionGeneration())}
        >
          {missed.isPending ? 'Saving…' : 'Missed'}
        </button>
      </div>
      {missed.isError && (
        <p class="yesterday-regimen-error" role="alert">
          Could not mark as missed. {pharmacologyErrorMessage(missed.error)}
        </p>
      )}
    </aside>
  )
}

export function YesterdayRegimens({ date, timezone }: { date: string; timezone: string }) {
  const yesterday = localDateKey(subDays(new Date(`${date}T12:00:00`), 1))
  const plan = useQuery({
    ...regimenPlanQuery(yesterday, timezone),
    refetchInterval: 60_000,
    refetchOnWindowFocus: 'always',
  })
  return plan.data?.due_regimens
    .filter(
      (due) => due.incomplete_item_ids.length > 0 && regimenWasScheduled(due.regimen, yesterday, timezone),
    )
    .map((due) => (
      <YesterdayRegimen
        key={`${yesterday}:${timezone}:${due.regimen.id}`}
        date={yesterday}
        due={due}
        timezone={timezone}
      />
    ))
}
