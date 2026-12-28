import type { GoalStreak } from '@aurboda/api-spec'

import type { GoalProgress } from '../state/api'

import { goalBarColor, goalCloseness, goalFormat, isGoalKeptAtZero } from './goalFormat'
import { type StreakLine, streakLine } from './goalStreak'

interface GoalProgressBarProps {
  goal: GoalProgress
  showWindow?: boolean
  compact?: boolean
  streak?: GoalStreak
  best?: number
}

const GoalStreakText = ({ line }: { line: StreakLine }) => (
  <span class={`goal-streak ${line.tone}`}>
    <span class="goal-streak-dot" aria-hidden="true" />
    <span class="goal-streak-lead">{line.lead}</span>
    {line.rest && <span class="goal-streak-rest">{line.rest}</span>}
  </span>
)

interface GoalTargetsProps {
  min?: number
  max?: number
  format: (value: number) => string
  line?: StreakLine
}

const GoalTargets = ({ min, max, format, line }: GoalTargetsProps) => (
  <>
    <div class="goal-targets">
      {min != null && <span class="target-label">Min: {format(min)}</span>}
      {max != null && <span class="target-label">Max: {format(max)}</span>}
      {line && <GoalStreakText line={line} />}
    </div>
    {line?.best && <div class="goal-streak-best">{line.best}</div>}
  </>
)

const visibleLine = (
  goal: GoalProgress,
  streak: GoalStreak | undefined,
  best: number | undefined,
  compact: boolean | undefined,
): StreakLine | undefined => {
  if (!streak || (compact && streak.state !== 'open')) return undefined
  return streakLine(goal, streak, compact ? undefined : best)
}

export function GoalProgressBar({ goal, showWindow, compact, streak, best }: GoalProgressBarProps) {
  const { current, max, min } = goal

  const { format, label, losingTomorrow, windowLabel } = goalFormat(goal)
  const valueText = format(current)
  const losingText = compact ? '' : losingTomorrow

  const target = max ?? min ?? 1
  const progressPercent = target > 0 ? Math.max(0, (current / target) * 100) : current > target ? 100 : 0
  const minPercent = min && max ? (min / max) * 100 : 100
  const overflow = progressPercent > 100 ? progressPercent - 100 : 0
  const cappedProgress = Math.min(progressPercent, 100)

  const barColor = goalBarColor(goal)
  const closeness = goalCloseness(goal)
  const kept = isGoalKeptAtZero(goal)
  const line = visibleLine(goal, streak, best, compact)

  return (
    <div class="goal-progress">
      <div class="goal-header">
        <span class="goal-label">
          {label}
          {showWindow && <span class="goal-window"> ({windowLabel})</span>}
        </span>
        {losingText && <span class="losing-tomorrow">({losingText} tomorrow)</span>}
        <span class="goal-value" title={kept ? 'Goal kept' : undefined}>
          {kept && '★ '}
          {valueText}
        </span>
      </div>

      <div class="progress-container">
        <div
          class={`progress-bar ${barColor}`}
          style={{ '--goal-closeness': closeness, width: `${cappedProgress}%` }}
        />
        {min != null && max != null && max > 0 && (
          <div class="min-marker" style={{ left: `${minPercent}%` }} />
        )}
      </div>

      {overflow > 0 && (
        <div class="progress-container overflow">
          <div
            class={`progress-bar ${barColor}`}
            style={{ '--goal-closeness': closeness, width: `${Math.min(overflow, 100)}%` }}
          />
        </div>
      )}

      <GoalTargets min={min} max={max} format={format} line={line} />
    </div>
  )
}
