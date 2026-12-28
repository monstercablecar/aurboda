import { afterAll, beforeAll, expect, test, vi } from 'vitest'

import { query } from '../db/connection.ts'
import { getTestUser, startTestDb, stopTestDb } from '../test/db-test-helper.ts'
import { importZero } from './zero-import.ts'
beforeAll(async () => {
  await startTestDb()
}, 120000)
afterAll(stopTestDb)
test('concurrent retries, equivalent fasts and manually removed fasts stay deduplicated', async () => {
  const user = getTestUser()
  const fast = {
    id: 'one',
    start: new Date('2024-01-01T10:00:00Z'),
    end: new Date('2024-01-03T10:00:00Z'),
    goal_hours: 36,
  }
  const payload = { fasts: [fast], ongoing: 0, unreadable: 0 }
  const results = await Promise.all([importZero(user, payload), importZero(user, payload)])
  expect(results.reduce((n, r) => n + r.imported, 0)).toBe(1)
  expect((await query(user, "SELECT data FROM activities WHERE source='zero'")).rows).toEqual([
    { data: { goal_hours: 36, kind: 'extended' } },
  ])
  expect((await importZero(user, { ...payload, fasts: [{ ...fast, id: 'two' }] })).duplicates).toBe(1)
  await query(user, "UPDATE activities SET deleted_at=now() WHERE source='zero'")
  expect((await importZero(user, payload)).imported).toBe(0)

  await query(user, "UPDATE activities SET source='manual', external_id=NULL WHERE source='zero'")
  const notify = vi.fn()
  const later = {
    ...fast,
    id: 'later',
    start: new Date('2024-02-01T10:00:00Z'),
    end: new Date('2024-02-02T10:00:00Z'),
  }
  const batch = { ...payload, fasts: [later, fast] }
  expect((await importZero(user, batch, notify)).imported).toBe(2)
  expect((await importZero(user, batch, notify)).duplicates).toBe(2)
  expect(notify).toHaveBeenCalledTimes(1)
  expect(notify).toHaveBeenCalledWith(user, 'fasting', fast.start, later.end)
})
