import type { QuestionnaireTemplate } from '@aurboda/api-spec'

import { treatmentStageLabel } from './model'

export function AssessmentCard({
  completed,
  onCustomize,
  onOpen,
  template,
}: {
  completed: boolean
  onCustomize?: () => void
  onOpen: () => void
  template: QuestionnaireTemplate
}) {
  return (
    <article class={`treatments-card assessment-card${completed ? ' completed' : ''}`}>
      <div>
        <p class="treatments-kicker">{treatmentStageLabel(template.moment)}</p>
        <h3>{template.display_name}</h3>
        {template.description && <p>{template.description}</p>}
      </div>
      <div class="assessment-card-actions">
        {onCustomize && (
          <button
            aria-label={`Customize ${template.display_name}`}
            class="assessment-customize"
            type="button"
            onClick={onCustomize}
          >
            Customize
          </button>
        )}
        <button
          class={completed ? 'btn-secondary compact-button' : 'btn-primary compact-button'}
          type="button"
          onClick={onOpen}
        >
          {completed ? 'Add another' : 'Check in'}
        </button>
      </div>
    </article>
  )
}
