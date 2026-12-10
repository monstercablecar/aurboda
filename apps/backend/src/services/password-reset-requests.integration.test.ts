import { beforeAll, afterAll, beforeEach, expect, test } from 'vitest'

import { startTestDb, stopTestDb, getTestDbClient } from '../test/db-test-helper.ts'
import { createCentralDb, CREATE_PASSWORD_RESET_REQUESTS_TABLE } from './central-db.ts'
const db = createCentralDb({
  getClient: async () => getTestDbClient(),
  withTransaction: async (run) => run(getTestDbClient()),
})
beforeAll(async () => {
  await startTestDb()
  await getTestDbClient().query(CREATE_PASSWORD_RESET_REQUESTS_TABLE)
}, 120000)
afterAll(async () => {
  await stopTestDb()
})
beforeEach(async () => {
  await getTestDbClient().query('TRUNCATE password_reset_requests')
})
test('coalesces simultaneous repeats, normalizes addresses, and preserves request time', async () => {
  const answers = await Promise.all([
    db.requestPasswordReset('Ada@Example.com'),
    db.requestPasswordReset('ada@example.com'),
  ])
  expect(answers.filter(Boolean)).toHaveLength(1)
  expect(await db.listPasswordResetRequests()).toEqual([
    { email: 'ada@example.com', requested_at: expect.any(String) },
  ])
})
test('prunes old requests and admits a new request after a day', async () => {
  await getTestDbClient().query(
    "INSERT INTO password_reset_requests VALUES ('old@example.com', NOW() - INTERVAL '31 days'), ('ada@example.com', NOW() - INTERVAL '2 days')",
  )
  expect(await db.requestPasswordReset('ada@example.com')).toBe(true)
  expect((await db.listPasswordResetRequests()).map((row) => row.email)).toEqual(['ada@example.com'])
})
