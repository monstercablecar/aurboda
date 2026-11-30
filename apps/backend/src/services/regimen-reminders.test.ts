import type { AdministrationEvent, Regimen } from '@aurboda/api-spec'

import { describe, expect, test } from 'vitest'

import { regimenReminderOccurrences, unrecordedRegimenItems } from './regimen-reminders.ts'

const regimen = (): Regimen =>
  ({
    id: 'regimen',
    status: 'active',
    schedule: { type: 'daily' },
    reminder: {
      enabled: true,
      minutes_before: [10],
      scheduled_local_time: '08:00',
      timezone: 'America/Denver',
    },
    items: [{ id: 'item', paused: false, substance: { status: 'active' } }],
  }) as Regimen
const at = (value: string, r = regimen()) => regimenReminderOccurrences([r], 'UTC', new Date(value))

test('default before and after produce separate reminders and no on-time reminder', () => {
  expect(at('2026-11-29T14:49:59Z')).toEqual([])
  expect(at('2026-11-29T14:50:00Z')[0]).toMatchObject({
    offset: -10,
    date: '2026-11-29',
    scheduled_at: '2026-11-29T15:00:00.000Z',
    item_ids: ['item'],
  })
  expect(at('2026-11-29T15:00:00Z')).toEqual([])
  expect(at('2026-11-29T15:10:00Z')[0].offset).toBe(10)
})
test('shared times group items, item overrides produce independent occurrences', () => {
  const r = regimen()
  r.items.push({ ...r.items[0], id: 'second' }, { ...r.items[0], id: 'later', scheduled_local_time: '09:00' })
  expect(at('2026-11-29T14:50:00Z', r)[0].item_ids).toEqual(['item', 'second'])
  expect(at('2026-11-29T15:50:00Z', r).find((o) => o.offset === -10)?.item_ids).toEqual(['later'])
})
test('midnight reminders resolve the adjacent occurrence date', () => {
  const r = regimen()
  r.reminder.scheduled_local_time = '00:05'
  expect(at('2026-11-30T06:55:00Z', r)[0].date).toBe('2026-11-30')
  r.reminder.scheduled_local_time = '23:55'
  expect(at('2026-11-30T07:05:00Z', r)[0].date).toBe('2026-11-29')
})
test('DST uses compatible gap handling and sends only once in the repeated hour', () => {
  const r = regimen()
  r.reminder.scheduled_local_time = '02:30'
  expect(at('2026-03-08T09:20:00Z', r)[0].scheduled_at).toBe('2026-03-08T09:30:00.000Z')
  r.reminder.scheduled_local_time = '01:30'
  expect(at('2026-11-01T07:20:00Z', r)[0].scheduled_at).toBe('2026-11-01T07:30:00.000Z')
  expect(at('2026-11-01T08:20:00Z', r).some((o) => o.offset === -10)).toBe(false)
})
describe('eligibility', () => {
  test.each(['paused', 'archived'] as const)('%s regimens do not notify', (status) => {
    const r = regimen()
    r.status = status
    expect(at('2026-11-29T14:50:00Z', r).some((o) => o.offset === -10)).toBe(false)
  })
  test('disabled, untimed, paused items and inactive substances do not notify', () => {
    for (const mutate of [
      (r: Regimen) => {
        r.reminder.enabled = false
      },
      (r: Regimen) => {
        r.reminder.scheduled_local_time = null
      },
      (r: Regimen) => {
        r.items[0].paused = true
      },
      (r: Regimen) => {
        r.items[0].substance.status = 'inactive'
      },
    ]) {
      const r = regimen()
      mutate(r)
      expect(at('2026-11-29T14:50:00Z', r)).toEqual([])
    }
  })
  test('recurrence, bounds and item overrides are honored', () => {
    const r = regimen()
    r.schedule = { type: 'weekdays', weekdays: [1] }
    expect(at('2026-11-29T14:50:00Z', r)).toEqual([])
    r.items[0].schedule_override = { type: 'daily' }
    expect(at('2026-11-29T14:50:00Z', r)).toHaveLength(1)
    r.end_date = '2026-11-28'
    expect(at('2026-11-29T14:50:00Z', r)).toEqual([])
    r.end_date = null
    r.items[0].start_date = '2026-11-30'
    expect(at('2026-11-29T14:50:00Z', r).some((o) => o.offset === -10)).toBe(false)
  })
  test('interval rules, including tiny legacy intervals, do not schedule calendar reminders', () => {
    const r = regimen()
    r.schedule = { type: 'interval', anchor_at: '2026-11-29T14:00:00Z', interval_hours: 6 }
    expect(at('2026-11-29T19:50:00Z', r)).toEqual([])
    r.schedule.interval_hours = 1e-100
    expect(at('2026-11-29T19:50:00Z', r)).toEqual([])
  })
})
test('all recorded outcomes suppress reminders; voided events do not', () => {
  const r = regimen()
  const occurrence = at('2026-11-29T15:10:00Z', r)[0]
  for (const status of ['taken', 'skipped', 'canceled', 'unknown', 'delayed', 'partially_taken'] as const) {
    expect(
      unrecordedRegimenItems(occurrence, r, [
        { regimen_item_id: 'item', status, administered_at: '2026-11-29T15:01:00Z' } as AdministrationEvent,
      ]),
    ).toEqual([])
  }
  expect(
    unrecordedRegimenItems(occurrence, r, [
      {
        regimen_item_id: 'item',
        status: 'entered_in_error',
        administered_at: '2026-11-29T15:01:00Z',
      } as AdministrationEvent,
    ]),
  ).toEqual(['item'])
})
test('a previous day or different scheduled interval does not suppress this occurrence', () => {
  const r = regimen()
  const occurrence = at('2026-11-29T15:10:00Z', r)[0]
  expect(
    unrecordedRegimenItems(occurrence, r, [
      {
        regimen_item_id: 'item',
        status: 'taken',
        administered_at: '2026-11-28T15:01:00Z',
      } as AdministrationEvent,
    ]),
  ).toEqual(['item'])
})

test('explicit next-day midnight occurrence suppresses follow-up after taking at the before reminder', () => {
  const r = regimen()
  r.reminder.scheduled_local_time = '00:05'
  const occurrence = at('2026-11-30T07:15:00Z', r)[0]
  expect(
    unrecordedRegimenItems(occurrence, r, [
      {
        regimen_item_id: 'item',
        status: 'taken',
        administered_at: '2026-11-30T06:55:00Z',
        scheduled_at: '2026-11-30T07:05:00Z',
      } as AdministrationEvent,
    ]),
  ).toEqual([])
})
