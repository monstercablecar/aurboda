import type { AdministrationEvent, TodayResponse } from '@aurboda/api-spec'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'preact/hooks'

import { confirmRegimen, pharmacologyErrorMessage } from '../../state/api'
import { currentSessionGeneration } from '../../state/sessionBoundary'
import { newId } from '../../utils/uuid'
import {
  buildConfirmRegimenBody,
  isoToLocalDateTime,
  nowLocalDateTime,
  regimenDefaultTime,
  regimenItemDrafts,
  sharedRegimenScheduledAt,
  stableActionKey,
  type ConfirmItemDraft,
} from './model'
import { regimenPlanQuery, regimenWasScheduled } from './regimen-plan'

type DueRegimen = TodayResponse['data']['due_regimens'][number]

const confirmationTimeHint = (fromYesterdayPrompt: boolean, needsActualTime: boolean): string => {
  if (fromYesterdayPrompt) return 'Check the suggested time and edit it to match when you took the dose.'
  return needsActualTime
    ? 'Enter the actual date and time for this historical entry. No time has been filled in for you.'
    : 'Check the actual date and time before saving. For an earlier dose, enter when it happened.'
}

function RegimenConfirmationResult({
  result,
  regimenName,
  onCancel,
}: {
  result: AdministrationEvent[]
  regimenName: string
  onCancel: () => void
}) {
  return (
    <section class="treatments-form" aria-live="polite">
      <h2>{result.length ? 'Recorded' : 'Already recorded'}</h2>
      <p>
        {result.length
          ? `${result.length} administration${result.length === 1 ? '' : 's'} saved for ${regimenName}.`
          : 'The selected items already have a recorded outcome.'}
      </p>
      <ul class="item-list">
        {result.map((event) => (
          <li key={event.id}>
            <span>{new Date(event.administered_at).toLocaleTimeString([], { timeStyle: 'short' })}</span>
            <strong>
              {event.dose} {event.dose_unit}
            </strong>
          </li>
        ))}
      </ul>
      <button class="btn-primary" type="button" onClick={onCancel}>
        Done
      </button>
    </section>
  )
}

export function ConfirmRegimen({
  date,
  due,
  fromYesterdayPrompt = false,
  onCancel,
  onSaved,
  timezone,
}: {
  date: string
  due: DueRegimen
  fromYesterdayPrompt?: boolean
  onCancel: () => void
  onSaved: (events: AdministrationEvent[]) => void
  timezone: string
}) {
  const queryClient = useQueryClient()
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
  const needsActualTime = date < today || due.incomplete_item_ids.length > 0
  const [drafts, setDrafts] = useState<ConfirmItemDraft[]>(() =>
    regimenItemDrafts(due.regimen).filter(
      (item) =>
        (!fromYesterdayPrompt || due.incomplete_item_ids.includes(item.item_id)) &&
        !due.confirmed_item_ids.includes(item.item_id) &&
        !due.regimen.items.find((source) => source.id === item.item_id)?.paused,
    ),
  )
  const [actualLocal, setActualLocal] = useState(() => {
    if (!fromYesterdayPrompt) return needsActualTime ? '' : nowLocalDateTime()
    const remaining = due.regimen.items.filter((item) => drafts.some((draft) => draft.item_id === item.id))
    return isoToLocalDateTime(
      regimenDefaultTime(
        date,
        due.regimen.reminder?.timezone ?? timezone,
        sharedRegimenScheduledAt(remaining),
      ),
    )
  })
  const [error, setError] = useState('')
  const [result, setResult] = useState<AdministrationEvent[] | null>(null)
  const [idempotencyKey] = useState(() => stableActionKey(`regimen:${due.regimen.id}`, newId))
  const items = fromYesterdayPrompt
    ? drafts.filter((draft) => due.incomplete_item_ids.includes(draft.item_id))
    : drafts
  const selectedCount = items.filter((item) => item.selected).length
  const isPartial = selectedCount > 0 && selectedCount < items.length
  const mutation = useMutation({
    mutationFn: async (session: number) => {
      let selected = items.filter((item) => item.selected)
      let configured = due.regimen.items
      if (fromYesterdayPrompt) {
        const plan = await queryClient.fetchQuery({ ...regimenPlanQuery(date, timezone), staleTime: 0 })
        if (session !== currentSessionGeneration()) {
          throw new Error('Your session changed. Please reopen the form.')
        }
        const latest = plan.due_regimens.find((entry) => entry.regimen.id === due.regimen.id)
        if (!latest || !regimenWasScheduled(latest.regimen, date, timezone)) {
          throw new Error('This regimen is unavailable for that date.')
        }
        selected = selected.filter((item) => latest.incomplete_item_ids.includes(item.item_id))
        configured = latest.regimen.items
        if (selected.length === 0) throw new Error('The selected items already have a recorded outcome.')
      }
      const scheduledAt = sharedRegimenScheduledAt(
        configured.filter((item) => selected.some((draft) => draft.item_id === item.id)),
        fromYesterdayPrompt ? undefined : date,
      )
      const body = buildConfirmRegimenBody({
        actualLocal,
        idempotencyKey,
        items: selected,
        scheduledAt,
        timezone,
      })
      if (body.items.length === 0) throw new Error('Select at least one item to record.')
      return confirmRegimen(due.regimen.id, {
        ...body,
        ...(fromYesterdayPrompt && { occurrence_date: date }),
      })
    },
    onError: (mutationError) => setError(pharmacologyErrorMessage(mutationError)),
    onSuccess: (events) => {
      setError('')
      setResult(events)
      onSaved(events)
    },
  })

  const updateItem = (id: string, updates: Partial<ConfirmItemDraft>) =>
    setDrafts((current) => current.map((item) => (item.item_id === id ? { ...item, ...updates } : item)))

  if (result) {
    return <RegimenConfirmationResult result={result} regimenName={due.regimen.name} onCancel={onCancel} />
  }

  return (
    <form
      class="treatments-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!mutation.isPending) mutation.mutate(currentSessionGeneration())
      }}
    >
      <div class="form-heading">
        <div>
          <p class="treatments-kicker">Confirm stack</p>
          <h2>{due.regimen.name}</h2>
        </div>
        <button class="icon-button" type="button" onClick={onCancel} aria-label="Close confirmation">
          ×
        </button>
      </div>
      <label class="field full-field">
        <span>Actually administered at</span>
        <input
          required
          type="datetime-local"
          value={actualLocal}
          onInput={(event) => setActualLocal((event.target as HTMLInputElement).value)}
        />
      </label>
      <p class="form-hint">{confirmationTimeHint(fromYesterdayPrompt, needsActualTime)}</p>
      {due.regimen.items.some((item) => Number(item.scheduled_local_time?.slice(0, 2) ?? -1) >= 18) && (
        <p class="form-hint">
          Evening doses scheduled for 6 p.m. or later count toward the previous night when taken before 6 a.m.
          Keep the actual date and time taken; tonight’s stack stays unfinished.
        </p>
      )}
      {fromYesterdayPrompt && items.length === 0 && (
        <p role="status">There are no unrecorded items for this regimen.</p>
      )}
      <fieldset class="confirm-items">
        <legend>Items to record</legend>
        {items.map((item) => {
          const configured = due.regimen.items.find((candidate) => candidate.id === item.item_id)!
          return (
            <div class={`confirm-item${item.selected ? '' : ' unselected'}`} key={item.item_id}>
              <label class="check-label">
                <input
                  type="checkbox"
                  checked={item.selected}
                  onChange={(event) =>
                    updateItem(item.item_id, { selected: (event.target as HTMLInputElement).checked })
                  }
                />
                <strong>{configured.substance.display_name}</strong>
              </label>
              <div class="form-grid compact-grid">
                <label class="field">
                  <span>Dose</span>
                  <input
                    disabled={!item.selected}
                    min="0"
                    required={item.selected}
                    step="any"
                    type="number"
                    value={item.dose}
                    onInput={(event) =>
                      updateItem(item.item_id, { dose: (event.target as HTMLInputElement).value })
                    }
                  />
                </label>
                <label class="field">
                  <span>Unit</span>
                  <input
                    disabled={!item.selected}
                    required={item.selected}
                    value={item.dose_unit}
                    onInput={(event) =>
                      updateItem(item.item_id, { dose_unit: (event.target as HTMLInputElement).value })
                    }
                  />
                </label>
                <label class="field">
                  <span>Route</span>
                  <input
                    disabled={!item.selected}
                    value={item.route}
                    onInput={(event) =>
                      updateItem(item.item_id, { route: (event.target as HTMLInputElement).value })
                    }
                  />
                </label>
                <label class="field">
                  <span>Outcome</span>
                  <select
                    disabled={!item.selected}
                    value={item.status}
                    onChange={(event) =>
                      updateItem(item.item_id, {
                        status: (event.target as HTMLSelectElement).value as ConfirmItemDraft['status'],
                      })
                    }
                  >
                    <option value="taken">Taken</option>
                    <option value="delayed">Delayed</option>
                    <option value="partially_taken">Partially taken</option>
                    <option value="skipped">Skipped</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </label>
              </div>
            </div>
          )
        })}
      </fieldset>
      {isPartial && (
        <p class="partial-callout">
          Partial confirmation: only {selectedCount} selected item(s) will be saved.
        </p>
      )}
      {error && (
        <p class="form-error" role="alert">
          {error}
        </p>
      )}
      <div class="form-actions">
        <button class="btn-secondary" type="button" onClick={onCancel}>
          Cancel
        </button>
        <button class="btn-primary" type="submit" disabled={mutation.isPending || selectedCount === 0}>
          {mutation.isPending ? 'Saving…' : isPartial ? 'Confirm selected' : 'Confirm all'}
        </button>
      </div>
    </form>
  )
}
