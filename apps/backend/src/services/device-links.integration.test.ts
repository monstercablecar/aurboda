import { beforeAll, afterAll, test, expect, vi } from 'vitest'

import { query, withUserTransaction } from '../db/connection.ts'
import { getTestUser, startTestDb, stopTestDb } from '../test/db-test-helper.ts'
import { DEVICE_LINKS_TABLE } from './central-db.ts'
import { reserveLink } from './device-links.ts'
beforeAll(async () => {
  await startTestDb()
  await query(getTestUser(), DEVICE_LINKS_TABLE)
}, 120000)
afterAll(stopTestDb)
test('one concurrent claimant wins and a broken replacement keeps the old generation', async () => {
  const u = getTestUser()
  const store = vi.fn(async (_slot: string) => {})
  const claim = (owner: string, id: string) =>
    withUserTransaction(u, (tx) => reserveLink(tx, 'wahoo', id, owner, store))
  const results = await Promise.allSettled([claim('alice', '8'), claim('bob', '8')])
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  expect(store).toHaveBeenCalledOnce()
  const before = (await query(u, 'SELECT * FROM device_links')).rows[0]
  await expect(
    withUserTransaction(u, (tx) =>
      reserveLink(tx, 'wahoo', '10', before.username, async () => {
        throw new Error('interrupted')
      }),
    ),
  ).rejects.toThrow('interrupted')
  expect((await query(u, 'SELECT * FROM device_links')).rows).toEqual([before])
  await claim(before.username, '11')
  expect(store.mock.calls[1][0]).not.toBe(store.mock.calls[0][0])
})
