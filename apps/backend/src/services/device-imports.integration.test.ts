import { beforeAll, afterAll, test, expect, vi } from 'vitest'

import { query } from '../db/connection.ts'
import { startTestDb, stopTestDb, getTestUser } from '../test/db-test-helper.ts'
import { saveWorkout } from './device-imports.ts'
beforeAll(async () => {
  await startTestDb()
}, 120000)
afterAll(stopTestDb)
test('Wahoo retries preserve one workout and its samples', async () => {
  const user = getTestUser()
  const notify = vi.fn()
  const time = new Date('2025-01-10T14:12:00Z')
  const entries = [
    {
      activity_type: 'biking' as const,
      start_time: time,
      end_time: new Date(time.getTime() + 600000),
      title: 'Ride',
      data: {},
      timeSeries: [{ metric: 'heart_rate', time, value: 100 }],
    },
  ]
  expect(
    (
      await Promise.all([saveWorkout(user, 123, entries, notify), saveWorkout(user, 123, entries, notify)])
    ).sort(),
  ).toEqual([0, 1])
  expect(notify).toHaveBeenCalledOnce()
  expect((await query(user, "SELECT 1 FROM time_series WHERE source='wahoo'")).rows).toHaveLength(1)
})
