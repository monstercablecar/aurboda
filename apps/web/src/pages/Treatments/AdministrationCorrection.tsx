import type { AdministrationEvent } from '@aurboda/api-spec'
import type { ComponentChildren } from 'preact'

import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'preact/hooks'

import {
  correctRegimenConfirmation,
  fetchRegimenConfirmation,
  pharmacologyErrorMessage,
  updateAdministration,
} from '../../state/api'
import { actualVsScheduledLabel, isoToLocalDateTime, localDateTimeToIso } from './model'

interface CorrectionButtonProps {
  administration: AdministrationEvent
  notify: (message: string) => void
  onRefresh: () => Promise<unknown>
  substanceNames: Map<string, string>
}

const entryName = (event: AdministrationEvent, names: Map<string, string>) =>
  names.get(event.substance_id) ?? 'Administration'

interface DoseDetails {
  dose: string
  unit: string
  route: string
}

const doseDetails = ({ dose, dose_unit, route }: AdministrationEvent): DoseDetails => ({
  dose: String(dose ?? ''),
  unit: dose_unit ?? '',
  route: route ?? '',
})

const detailChanges = (initial: DoseDetails, current: DoseDetails) => ({
  ...(current.dose !== initial.dose && { dose: current.dose ? Number(current.dose) : null }),
  ...(current.unit !== initial.unit && { dose_unit: current.unit || null }),
  ...(current.route !== initial.route && { route: current.route || null }),
})

function CorrectionForm({
  administration,
  children,
  group,
  onCancel,
  onSaved,
}: {
  administration: AdministrationEvent
  children: ComponentChildren
  group: AdministrationEvent[]
  onCancel: () => void
  onSaved: (message: string) => void
}) {
  const wholeRegimen = group.length > 0
  const mixedTimes = group.some((event) => event.administered_at !== administration.administered_at)
  const initialTime = mixedTimes ? '' : isoToLocalDateTime(administration.administered_at)
  const initial = doseDetails(administration)
  const [draft, setDraft] = useState<Partial<DoseDetails & { actualLocal: string }>>({})
  const [reason, setReason] = useState('')
  const [mistake, setMistake] = useState(false)
  const values = { ...initial, actualLocal: initialTime, ...draft }
  const { actualLocal } = values
  const timeChanged = !['', initialTime].includes(actualLocal)
  const details = detailChanges(initial, values)
  const canSave = mistake || timeChanged || (!wholeRegimen && Object.keys(details).length > 0)
  const mutation = useMutation({
    mutationFn: async () => {
      const reasonText = reason.trim()
      const change = mistake
        ? { status: 'entered_in_error' as const }
        : timeChanged
          ? { administered_at: localDateTimeToIso(actualLocal) }
          : {}
      const body = { ...change, ...(reasonText && { correction_reason: reasonText }) }
      if (wholeRegimen) {
        await correctRegimenConfirmation(administration.id, body)
      } else {
        await updateAdministration(administration.id, mistake ? body : { ...body, ...details })
      }
    },
    onSuccess: () => {
      const subject = wholeRegimen ? 'Regimen' : 'Administration'
      onSaved(mistake ? `${subject} marked as logged by mistake.` : `${subject} corrected.`)
    },
  })

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (!mutation.isPending && canSave) mutation.mutate()
      }}
    >
      <fieldset class="correction-fields" disabled={mutation.isPending}>
        {children}
        <div class="form-grid compact-grid">
          <label class="field full-field">
            <span>Correction</span>
            <select
              value={mistake ? 'mistake' : 'edit'}
              onChange={(event) => setMistake(event.currentTarget.value === 'mistake')}
            >
              <option value="edit">{wholeRegimen ? 'Change actual time' : 'Edit administration'}</option>
              <option value="mistake">Mark as logged by mistake</option>
            </select>
          </label>
          {mistake ? (
            <p class="full-field">
              {wholeRegimen
                ? 'This clears the recorded outcomes for these items and keeps their correction history.'
                : 'This clears the recorded outcome and keeps its correction history.'}
            </p>
          ) : (
            <>
              <label class="field full-field">
                <span>{wholeRegimen ? 'Actual time for all entries' : 'Actually administered at'}</span>
                <input
                  required
                  type="datetime-local"
                  value={actualLocal}
                  onInput={(event) => setDraft({ ...draft, actualLocal: event.currentTarget.value })}
                />
                {mixedTimes && (
                  <small>These entries have different times. Choose a time to apply to all.</small>
                )}
              </label>
              {!wholeRegimen && (
                <>
                  <label class="field">
                    <span>Dose</span>
                    <input
                      min="0"
                      step="any"
                      type="number"
                      value={values.dose}
                      onInput={(event) => setDraft({ ...draft, dose: event.currentTarget.value })}
                    />
                  </label>
                  <label class="field">
                    <span>Unit</span>
                    <input
                      maxLength={20}
                      value={values.unit}
                      onInput={(event) => setDraft({ ...draft, unit: event.currentTarget.value })}
                    />
                  </label>
                  <label class="field full-field">
                    <span>Route</span>
                    <input
                      maxLength={100}
                      value={values.route}
                      onInput={(event) => setDraft({ ...draft, route: event.currentTarget.value })}
                    />
                  </label>
                </>
              )}
            </>
          )}
          <label class="field full-field">
            <span>Reason for correction (optional)</span>
            <textarea
              maxLength={2000}
              rows={2}
              value={reason}
              onInput={(event) => setReason(event.currentTarget.value)}
            />
          </label>
        </div>
        {mutation.error && (
          <p class="form-error" role="alert">
            {pharmacologyErrorMessage(mutation.error)}
          </p>
        )}
        <div class="form-actions">
          <button class="btn-secondary" type="button" onClick={onCancel}>
            Cancel
          </button>
          <button class="btn-primary" type="submit" disabled={!canSave}>
            {mutation.isPending ? 'Saving…' : mistake ? 'Mark as logged by mistake' : 'Save correction'}
          </button>
        </div>
      </fieldset>
    </form>
  )
}

function RegimenCorrectionScope({
  administration,
  group,
  onIndividualChange,
  onSelect,
  selected,
  substanceNames,
  wholeRegimen,
}: Pick<CorrectionButtonProps, 'administration' | 'substanceNames'> & {
  group: AdministrationEvent[]
  onIndividualChange: (individual: boolean) => void
  onSelect: (id: string) => void
  selected: AdministrationEvent
  wholeRegimen: boolean
}) {
  return (
    <div class="correction-scope">
      <div class="inline-toggles" role="group" aria-label="Correction scope">
        <button
          class={wholeRegimen ? 'choice-chip selected' : 'choice-chip'}
          type="button"
          aria-pressed={wholeRegimen}
          onClick={() => onIndividualChange(false)}
        >
          Whole regimen
        </button>
        <button
          class={wholeRegimen ? 'choice-chip' : 'choice-chip selected'}
          type="button"
          aria-pressed={!wholeRegimen}
          onClick={() => onIndividualChange(true)}
        >
          Individual item
        </button>
      </div>
      {wholeRegimen && (
        <>
          <p>
            {group.length} {group.length === 1 ? 'entry' : 'entries'} recorded together:{' '}
            {group.map((event) => entryName(event, substanceNames)).join(', ')}
          </p>
          {administration.scheduled_at && (
            <p>{actualVsScheduledLabel(administration.administered_at, administration.scheduled_at)}</p>
          )}
        </>
      )}
      {!wholeRegimen && group.length > 1 && (
        <label class="field">
          <span>Administration</span>
          <select value={selected.id} onChange={(event) => onSelect(event.currentTarget.value)}>
            {group.map((event) => (
              <option key={event.id} value={event.id}>
                {entryName(event, substanceNames)}
                {event.dose != null ? ` · ${event.dose} ${event.dose_unit ?? ''}` : ''}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  )
}

function CorrectionLoadState({
  error,
  onCancel,
  onChooseIndividual,
}: {
  error: Error | null
  onCancel: () => void
  onChooseIndividual: () => void
}) {
  return (
    <>
      {error ? (
        <p class="form-error" role="alert">
          {pharmacologyErrorMessage(error)}
        </p>
      ) : (
        <p role="status">Loading regimen entries…</p>
      )}
      <div class="form-actions">
        <button class="btn-secondary" type="button" onClick={onCancel}>
          Cancel
        </button>
        {error && (
          <button class="btn-secondary" type="button" onClick={onChooseIndividual}>
            Correct individual item
          </button>
        )}
      </div>
    </>
  )
}

function CorrectionDialog({
  administration,
  onCancel,
  onSaved,
  substanceNames,
}: Pick<CorrectionButtonProps, 'administration' | 'substanceNames'> & {
  onCancel: () => void
  onSaved: (message: string) => void
}) {
  const canGroup =
    !!administration.idempotency_key && ['regimen_confirmation', 'manual'].includes(administration.source)
  const confirmation = useQuery({
    enabled: canGroup,
    queryKey: ['pharmacology', 'regimen-confirmation', administration.id],
    queryFn: () => fetchRegimenConfirmation(administration.id),
    retry: false,
  })
  const [individual, setIndividual] = useState(false)
  const [selectedId, setSelectedId] = useState(administration.id)
  const group = confirmation.data ?? []
  const wholeRegimen = !individual && group.length > 0
  const anchor = group.find((event) => event.id === administration.id) ?? administration
  const selected = group.find((event) => event.id === selectedId) ?? anchor

  return (
    <div class="modal-backdrop" role="presentation">
      <div
        class="modal-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="administration-correction-title"
      >
        <div class="treatments-form correction-form">
          <div class="form-heading">
            <h2 id="administration-correction-title">
              {wholeRegimen ? 'Correct regimen' : 'Correct administration'}
            </h2>
          </div>
          {canGroup && !individual && (confirmation.isPending || confirmation.error) ? (
            <CorrectionLoadState
              error={confirmation.error}
              onCancel={onCancel}
              onChooseIndividual={() => setIndividual(true)}
            />
          ) : (
            <CorrectionForm
              key={wholeRegimen ? 'regimen' : selected.id}
              administration={wholeRegimen ? anchor : selected}
              group={wholeRegimen ? group : []}
              onCancel={onCancel}
              onSaved={onSaved}
            >
              {group.length > 0 && (
                <RegimenCorrectionScope
                  administration={anchor}
                  group={group}
                  onIndividualChange={setIndividual}
                  onSelect={setSelectedId}
                  selected={selected}
                  substanceNames={substanceNames}
                  wholeRegimen={wholeRegimen}
                />
              )}
            </CorrectionForm>
          )}
        </div>
      </div>
    </div>
  )
}

export function AdministrationCorrectionButton({
  administration,
  notify,
  onRefresh,
  substanceNames,
}: CorrectionButtonProps) {
  const [open, setOpen] = useState(false)
  if (administration.status === 'entered_in_error') return null
  return (
    <>
      <button
        type="button"
        aria-label={`Correct ${entryName(administration, substanceNames)}`}
        onClick={() => setOpen(true)}
      >
        Correct
      </button>
      {open && (
        <CorrectionDialog
          administration={administration}
          substanceNames={substanceNames}
          onCancel={() => setOpen(false)}
          onSaved={(message) => {
            setOpen(false)
            notify(message)
            void onRefresh()
          }}
        />
      )}
    </>
  )
}
