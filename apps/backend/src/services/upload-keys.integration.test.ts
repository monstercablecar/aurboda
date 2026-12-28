import { afterAll, beforeAll, test, expect } from 'vitest'

import { startTestDb, stopTestDb, getTestDbClient } from '../test/db-test-helper.ts'
import { hashSessionToken } from './central-auth-sessions.ts'
import { CENTRAL_USER_DELETES } from './central-deleted-usernames.ts'
import { manageKeys, resolveUpload, UPLOAD_KEYS_TABLE } from './upload-keys.ts'
beforeAll(async () => {
  await startTestDb()
  const client = getTestDbClient()
  await client.query(
    `CREATE TEMP TABLE deleted_usernames(username text);
 CREATE TEMP TABLE account_auth_state(username text primary key,generation integer default 0);
 CREATE TEMP TABLE auth_sessions(username text,token_hash text,generation integer,revoked_at timestamptz);` +
      UPLOAD_KEYS_TABLE.replace('CREATE TABLE', 'CREATE TEMP TABLE'),
  )
  await client.query("INSERT INTO auth_sessions VALUES ('alice',$1,0,null),('bob',$2,0,null)", [
    hashSessionToken('first'),
    hashSessionToken('second'),
  ])
}, 120000)
afterAll(stopTestDb)
test('keys cannot cross accounts, sessions, generations, sources or expiry boundaries', async () => {
  const db = getTestDbClient()
  const a = await manageKeys(db, 'alice', 'first')
  const b = await manageKeys(db, 'bob', 'second')
  if (!a || !b) throw new Error('Sessions unavailable')
  expect(await manageKeys(db, 'bob', 'first')).toBeNull()
  const change = { source: 'activitywatch', days: 1 } as const
  const created = await a.create(change)
  if (!created) throw new Error('Key unavailable')
  const { key, token } = created
  expect(JSON.stringify(await a.list())).not.toContain(token)
  expect(await resolveUpload(db, token, 'activitywatch')).toBe('alice')
  expect(await resolveUpload(db, token, 'android-usage')).toBeNull()
  expect(await b.revoke(key.id)).toBe(false)
  expect(await b.update(key.id, change)).toBe(false)
  expect(await a.update(key.id, { source: 'android-usage', days: 30 })).toBe(true)
  expect(await resolveUpload(db, token, 'activitywatch')).toBeNull()
  expect(await resolveUpload(db, token, 'android-usage')).toBe('alice')
  await db.query("UPDATE upload_keys SET expires_at=now()-interval '31 days'")
  expect(await resolveUpload(db, token, 'android-usage')).toBeNull()
  expect(await a.update(key.id, change)).toBe(false)
  await manageKeys(db, 'alice', 'first')
  expect(await a.list()).toEqual([])
  const next = await a.create(change)
  if (!next) throw new Error('Missing fresh key')
  await db.query("UPDATE account_auth_state SET generation=1 WHERE username='alice'")
  expect(await resolveUpload(db, next.token, 'activitywatch')).toBeNull()
  const other = await b.create(change)
  if (!other) throw new Error('Missing second account key')
  expect(await CENTRAL_USER_DELETES.upload_keys(db, 'alice')).toBe(1)
  expect(await resolveUpload(db, other.token, 'activitywatch')).toBe('bob')
  expect(await manageKeys(db, 'alice', 'first')).toBeNull()
})
