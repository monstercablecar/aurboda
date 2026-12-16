import { describe, expect, test } from 'vitest'

import type { Activity } from '../db/types.ts'

import { estimateSleep, reconcileSleep } from './sleep-reconciliation.ts'
const row = (
  id: string,
  source: Activity['source'],
  start: string,
  end: string,
  stages?: unknown[],
): Activity => ({
  id,
  source,
  activity_type: 'sleep',
  start_time: new Date(start),
  end_time: new Date(end),
  data: stages ? { stages } : {},
})
const stamp = (h: number) => `2026-11-01T${String(h).padStart(2, '0')}:00:00Z`
const stage = (start: number, end: number, value = 2) => ({
  startTime: stamp(start),
  endTime: stamp(end),
  stage: value,
})
const a = row('a', 'oura', stamp(1), stamp(5), [stage(1, 5)])
const b = row('b', 'garmin', stamp(0), stamp(6), [stage(0, 6)])
describe('source-aware sleep', () => {
  test('primary excludes overlapping competitors without extending bounds', () => {
    const result = reconcileSleep([a, b], { source_order: ['oura'] })
    expect(result.sessions).toHaveLength(1)
    expect(result.sessions[0].start_time).toEqual(a.start_time)
    expect(result.decisions.find((d) => d.activity.id === 'b')?.reason).toBe('competing_observation')
  })
  test('preserves fragmented blocks, gaps and separate daytime naps', () => {
    const second = row('c', 'oura', stamp(6), stamp(7), [stage(6, 7)])
    const nap = { ...row('d', 'manual', stamp(14), stamp(15)), activity_type: 'nap' }
    expect(reconcileSleep([a, b, second, nap], { source_order: ['oura'] }).sessions.map((s) => s.id)).toEqual(
      ['a', 'c', 'd'],
    )
  })
  test('awake wins, duplicate stages are unioned and missing gaps stay unknown', () => {
    const estimate = estimateSleep({
      ...a,
      data: { stages: [stage(1, 3), stage(1, 3), stage(2, 3, 1), stage(4, 5, 5)] },
    })
    expect(estimate.total_sleep_minutes).toBe(120)
    expect(estimate.awake_minutes).toBe(60)
    expect(estimate.unknown_minutes).toBe(60)
  })
  test('contradictory sleep stage becomes generic sleep', () => {
    expect(estimateSleep({ ...a, data: { stages: [stage(1, 5, 4), stage(1, 5, 5)] } }).stages[0].stage).toBe(
      2,
    )
  })
  test('unknown differs from recorded zero', () => {
    expect(estimateSleep({ ...a, data: {} }).total_sleep_minutes).toBeNull()
    expect(estimateSleep({ ...a, data: { stages: [stage(1, 5, 1)] } }).total_sleep_minutes).toBe(0)
  })
  test('does not report an unknown estimate as a zero-duration disagreement', () => {
    const unknown = { ...a, id: 'unknown', source: 'garmin' as const, data: {} }
    const result = reconcileSleep([a, unknown], { source_order: ['oura'] })
    expect(result.decisions.find((d) => d.activity.id === 'unknown')?.meaningful_disagreement).toBe(false)
  })
  test('preserves durations across DST offsets and midnight', () => {
    const dst = row('x', 'manual', '2026-11-01T01:30:00-06:00', '2026-11-01T01:30:00-07:00')
    expect(estimateSleep(dst).total_sleep_minutes).toBe(60)
  })
  test('preferences are reversible, exclude only derived data', () => {
    const before = JSON.stringify([a, b])
    expect(reconcileSleep([a, b], { excluded_sources: ['oura'] }).sessions[0].id).toBe('b')
    expect(JSON.stringify([a, b])).toBe(before)
  })
  test('sync order independent and repeated inputs idempotent with provider identity', () => {
    const original = { ...a, external_id: 'provider-sleep-1' },
      copy = { ...a, id: 'copy', external_id: 'provider-sleep-1' }
    const prefs = { source_order: ['oura'] }
    expect(reconcileSleep([b, original, copy], prefs).sessions).toEqual(
      reconcileSleep([copy, original, b], prefs).sessions,
    )
    expect(reconcileSleep([original, copy], prefs).sessions).toHaveLength(1)
  })
  test('manual moved override suppresses target independently of overlap or exclusions', () => {
    const correction = { ...row('edit', 'aurboda', stamp(8), stamp(9)), override_target_ids: ['a'] }
    expect(
      reconcileSleep([a, correction], { excluded_sources: ['aurboda'] }).sessions.map((s) => s.id),
    ).toEqual(['edit'])
  })
  test('latest revision of an identity wins deterministically', () => {
    const old = {
      ...a,
      data: { ...a.data, metadata: { id: 'same', lastModifiedTime: stamp(1) } },
      source: 'health_connect' as const,
    }
    const newer = {
      ...old,
      id: 'newer',
      end_time: new Date(stamp(6)),
      data: { ...old.data, metadata: { id: 'same', lastModifiedTime: stamp(2) } },
    }
    expect(reconcileSleep([old, newer]).sessions[0].id).toBe('newer')
  })
  test('fallback disabled does not discard primary; no same-day adjacency merge', () => {
    const adjacent = row('c', 'oura', stamp(5), stamp(6), [stage(5, 6)])
    expect(
      reconcileSleep([a, adjacent, b], { source_order: ['oura'], allow_unlisted_fallback: false }).sessions,
    ).toHaveLength(2)
  })
})

test('unknown-only or malformed stage entries are not zero sleep', () => {
  expect(estimateSleep({ ...a, data: { stages: [null, stage(1, 5, 0)] } }).total_sleep_minutes).toBeNull()
})
test('Garmin summary without timeline is known without invented stage positions', () => {
  const estimate = estimateSleep({
    ...a,
    data: { deep_sleep_seconds: 3600, light_sleep_seconds: 3600, rem_sleep_seconds: 1800 },
  })
  expect(estimate.total_sleep_minutes).toBe(150)
  expect(estimate.stages).toEqual([])
})
