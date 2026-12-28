import { afterAll, beforeAll, expect, test } from 'vitest'

import { getTestUser, startTestDb, stopTestDb } from '../test/db-test-helper.ts'
import { insertActivities } from './activities/index.ts'
import {
  getLiveCalendarEvents,
  restoreCalendarEventsBackInFeed,
  softDeleteCalendarEventsRemovedFromFeed,
} from './calendar-events.ts'
import { query } from './connection.ts'

beforeAll(async () => {
  await startTestDb()
}, 120000)
afterAll(async () => {
  await stopTestDb()
})
test('a moved UID returns under its new name and a manual deletion stays deleted', async () => {
  const user = getTestUser()
  const events = ['moved', 'manual'].map((external_id, i) => ({
    activity_type: 'calendar_event' as const,
    source: 'calendar' as const,
    external_id,
    start_time: new Date(2025, 1, 2 + i),
    data: { calendar_name: 'Work' },
  }))
  await insertActivities(user, events)
  await query(user, "UPDATE activities SET deleted_at = NOW() WHERE external_id = 'manual'")
  expect(await softDeleteCalendarEventsRemovedFromFeed(user, ['moved'], 'Other')).toBe(0)
  expect(await softDeleteCalendarEventsRemovedFromFeed(user, ['moved'], 'Work')).toBe(1)
  expect(await restoreCalendarEventsBackInFeed(user, ['moved', 'manual'])).toBe(1)
  await insertActivities(
    user,
    events.map((event) => ({ ...event, data: { calendar_name: 'Personal' } })),
  )
  expect((await getLiveCalendarEvents(user, 'Personal')).map((event) => event.external_id)).toEqual(['moved'])
  expect(await getLiveCalendarEvents(user, 'Work')).toEqual([])
})
