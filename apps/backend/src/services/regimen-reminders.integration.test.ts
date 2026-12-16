import { createRegimenBodySchema, notificationTypes } from '@aurboda/api-spec'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'

import { query } from '../db/connection.ts'
import { createAdministration, createRegimen, createSubstance, updateRegimen } from '../db/pharmacology.ts'
import { cleanTestDb, getTestUser, startTestDb, stopTestDb } from '../test/db-test-helper.ts'
import { getToday } from './pharmacology.ts'
import { deliverRegimenReminders } from './regimen-reminders.ts'
const user = getTestUser()
beforeAll(startTestDb, 120000)
afterAll(stopTestDb)
beforeEach(async () => {
  await cleanTestDb()
  await query(user, 'TRUNCATE regimens,substances,notifications,notification_preferences CASCADE')
})
const setup = async () => {
  const s = await createSubstance(user, {
    display_name: 'Synthetic',
    category: 'supplement',
    dose_unit: 'mg',
    status: 'active',
    tags: [],
    favorite: false,
  })
  const r = await createRegimen(
    user,
    createRegimenBodySchema.parse({
      name: 'Synthetic regimen',
      schedule: { type: 'daily' },
      reminder: {
        enabled: true,
        minutes_before: [10],
        scheduled_local_time: '08:00',
        timezone: 'America/Denver',
      },
      items: [{ substance_id: s.id, dose: 10, dose_unit: 'mg' }],
    }),
  )
  return { s, r }
}
const rows = async () =>
  (await query(user, "SELECT * FROM notifications WHERE type='regimen_reminder' ORDER BY created_at,id")).rows

test('default registry and schema supply both reminders without custom reminder records', () => {
  expect(notificationTypes).toContain('regimen_reminder')
  expect(createRegimenBodySchema.parse({ name: 'New', schedule: { type: 'daily' } }).reminder).toMatchObject({
    enabled: true,
    minutes_before: [10],
    minutes_after: [10],
  })
})
test('concurrent ticks store one grouped notification and before/after each occur once', async () => {
  const { r } = await setup()
  const before = new Date('2026-11-29T14:50:00Z'),
    after = new Date('2026-11-29T15:10:00Z')
  expect(
    (
      await Promise.all([deliverRegimenReminders(user, before), deliverRegimenReminders(user, before)])
    ).reduce((a, b) => a + b, 0),
  ).toBe(1)
  expect(await deliverRegimenReminders(user, after)).toBe(1)
  expect(await deliverRegimenReminders(user, after)).toBe(0)
  const ns = await rows()
  expect(ns).toHaveLength(2)
  expect(ns[0].link).toContain(`regimen=${r.id}&date=2026-11-29`)
  expect(ns[0].read_at).not.toBeNull()
  expect(ns[1]).toMatchObject({ in_app: true, push: true, title: 'Regimen reminder' })
  expect(JSON.stringify(ns.map((n) => [n.title, n.body]))).not.toContain('Synthetic')
  expect((await query(user, 'SELECT * FROM custom_reminders')).rows).toHaveLength(0)
})
test('recorded outcome withdraws earlier notification and suppresses after reminder', async () => {
  const { s, r } = await setup()
  await deliverRegimenReminders(user, new Date('2026-11-29T14:50:00Z'))
  await createAdministration(user, {
    substance_id: s.id,
    regimen_item_id: r.items[0].id,
    administered_at: '2026-11-29T15:00:00Z',
    timezone: 'America/Denver',
    status: 'skipped',
    source: 'manual',
    side_effects: [],
  })
  expect(await deliverRegimenReminders(user, new Date('2026-11-29T15:10:00Z'))).toBe(0)
  expect((await rows())[0]).toMatchObject({ push: false })
  expect((await rows())[0].read_at).not.toBeNull()
})
test('standard preferences support push-only and fully off', async () => {
  await setup()
  await query(
    user,
    "INSERT INTO notification_preferences(type,in_app,push) VALUES('regimen_reminder',false,true)",
  )
  await deliverRegimenReminders(user, new Date('2026-11-29T14:50:00Z'))
  expect((await rows())[0]).toMatchObject({ in_app: false, push: true })
  await query(user, "UPDATE notification_preferences SET push=false WHERE type='regimen_reminder'")
  expect(await deliverRegimenReminders(user, new Date('2026-11-29T15:10:00Z'))).toBe(0)
})
test('disabled/rescheduled regimens withdraw pending delivery and never send a downtime backlog', async () => {
  const { r } = await setup()
  await deliverRegimenReminders(user, new Date('2026-11-29T14:50:00Z'))
  await updateRegimen(user, r.id, { reminder: { ...r.reminder, enabled: false } })
  await deliverRegimenReminders(user, new Date('2026-11-29T14:51:00Z'))
  expect((await rows())[0]).toMatchObject({ push: false })
  expect((await rows())[0].read_at).not.toBeNull()
  await updateRegimen(user, r.id, { reminder: { ...r.reminder, enabled: true } })
  expect(await deliverRegimenReminders(user, new Date('2026-11-29T15:16:00Z'))).toBe(0)
})
test('Today resolves the common regimen time for cards and confirmation', async () => {
  const { r } = await setup()
  const today = await getToday(user, 'America/Denver', '2026-11-29')
  expect(today.due_regimens.find((d) => d.regimen.id === r.id)?.regimen.items[0].scheduled_local_time).toBe(
    '08:00',
  )
})

test('recording at the before reminder across midnight suppresses the follow-up', async () => {
  const { r, s } = await setup()
  await updateRegimen(user, r.id, { reminder: { ...r.reminder, scheduled_local_time: '00:05' } })
  await deliverRegimenReminders(user, new Date('2026-11-30T06:55:00Z'))
  await createAdministration(user, {
    substance_id: s.id,
    regimen_item_id: r.items[0].id,
    administered_at: '2026-11-30T06:55:00Z',
    scheduled_at: '2026-11-30T07:05:00Z',
    timezone: 'America/Denver',
    status: 'taken',
    dose: 10,
    dose_unit: 'mg',
    source: 'manual',
    side_effects: [],
  })
  const today = await getToday(user, 'America/Denver', '2026-11-30')
  expect(today.due_regimens.find((entry) => entry.regimen.id === r.id)?.confirmed_item_ids).toEqual([
    r.items[0].id,
  ])
  expect(await deliverRegimenReminders(user, new Date('2026-11-30T07:15:00Z'))).toBe(0)
  expect((await rows())[0].read_at).not.toBeNull()
})

test.each([
  {
    name: 'weekdays only',
    schedule: { type: 'weekdays' as const, weekdays: [1, 2, 3, 4, 5] },
    expected: [true, false, false, true],
  },
  {
    name: 'weekends only',
    schedule: { type: 'weekdays' as const, weekdays: [6, 7] },
    expected: [false, true, true, false],
  },
  {
    name: 'every other day across Sunday and month end',
    schedule: { type: 'every_n_days' as const, anchor_date: '2024-11-30', interval_days: 2 },
    expected: [false, true, false, true],
  },
  {
    name: 'individual Friday and Sunday toggles',
    schedule: { type: 'weekdays' as const, weekdays: [5, 7] },
    expected: [true, false, true, false],
  },
])('$name filters both reminder offsets and yesterday’s unrecorded plan', async ({ schedule, expected }) => {
  const { r } = await setup()
  await updateRegimen(user, r.id, { schedule })
  for (const [index, date] of ['2024-11-29', '2024-11-30', '2024-12-01', '2024-12-02'].entries()) {
    for (const time of ['14:50', '15:10']) {
      expect(await deliverRegimenReminders(user, new Date(`${date}T${time}:00Z`))).toBe(
        Number(expected[index]),
      )
    }
    const plan = await getToday(user, 'America/Denver', date)
    expect(plan.due_regimens.map((entry) => entry.regimen.id)).toEqual(expected[index] ? [r.id] : [])
    expect(plan.due_regimens.flatMap((entry) => entry.incomplete_item_ids)).toEqual(
      expected[index] ? [r.items[0].id] : [],
    )
    expect(plan.incomplete_items).toHaveLength(Number(expected[index]))
  }
})

test('turning off a day withdraws an existing reminder and clears the missed-dose candidate', async () => {
  const { r } = await setup()
  const before = new Date('2024-12-01T14:50:00Z')
  expect(await deliverRegimenReminders(user, before)).toBe(1)
  await updateRegimen(user, r.id, { schedule: { type: 'weekdays', weekdays: [1, 2, 3, 4, 5, 6] } })
  expect(await deliverRegimenReminders(user, new Date('2024-12-01T14:51:00Z'))).toBe(0)
  expect((await rows())[0]).toMatchObject({ push: false, read_at: expect.anything() })
  expect(await deliverRegimenReminders(user, new Date('2024-12-01T15:10:00Z'))).toBe(0)
  expect((await getToday(user, 'America/Denver', '2024-12-01')).due_regimens).toEqual([])
})
