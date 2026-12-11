import express from 'express'
import { createHash, randomUUID } from 'node:crypto'
import pg from 'pg'
import request from 'supertest'
import { beforeAll, afterAll, beforeEach, expect, test, vi } from 'vitest'

import type { OAuthToken } from '../services/central-db.ts'
import type * as Mutations from '../services/mutations.ts'
import type * as Queries from '../services/queries/index.ts'
import type { SyncProvider } from '../services/queries/index.ts'

import { createRateLimits } from '../api/rate-limit-middleware.ts'
import { createPersistentAuth } from '../auth.ts'
import { withTransaction } from '../db/pool.ts'
import { createMcpRouter } from '../mcp.ts'
import { createOAuthRouter } from '../routes/oauth-router.ts'
import { lockAuthAccount } from '../services/central-auth-sessions.ts'
import { createCentralDb } from '../services/central-db.ts'
import { addNote, getNotesInRange } from '../services/mutations.ts'
import {
  createAuthorizationCode,
  exchangeAuthorizationCode,
  refreshAccessToken,
  revokeConnection,
  validateAccessIdentity,
} from '../services/oauth.ts'
import { getDailySummary } from '../services/queries/index.ts'
import { accountUploadLimiter } from '../services/rate-limit.ts'
import { createTestDatabase, type TestDatabase } from '../test/db-test-helper.ts'

vi.mock('../services/queries/index.ts', async (original) => ({
  ...(await original<typeof Queries>()),
  getDailySummary: vi.fn(async () => ({ activities: [] })),
}))

vi.mock('../services/mutations.ts', async (original) => ({
  ...(await original<typeof Mutations>()),
  addNote: vi.fn(async (user: string) => ({ success: true, data: { owner: user } })),
  getNotesInRange: vi.fn(async (user: string) => [{ content: `${user} private synthetic note` }]),
}))

let database: TestDatabase
let pool: pg.Pool
const centralDb = createCentralDb({
  getClient: async () => pool,
  withTransaction: (fn) => withTransaction(pool, fn),
})
const auth = createPersistentAuth(centralDb)
const session = async (user: string) => centralDb.issueSession(user, await centralDb.getAuthGeneration(user))
beforeAll(async () => {
  database = await createTestDatabase('empty')
  pool = new pg.Pool({ connectionString: database.uri, max: 6 })
  await centralDb.initializeCentralDb()
})
afterAll(async () => {
  await pool.end()
  await database.drop()
})
const addGrant = async (username: string, scope: string | null = 'read', client_id = 'client') => {
  const grant: OAuthToken = {
    token: `aur_at_${username}_${client_id}`,
    token_type: 'access',
    username,
    client_id,
    scope,
    expires_at: new Date(Date.now() + 3600000),
    revoked: false,
    parent_token: null,
    created_at: new Date(),
  }
  if (!(await centralDb.getOAuthClient(client_id))) {
    await centralDb.createOAuthClient({
      client_id,
      client_name: 'Synthetic Assistant',
      redirect_uris: ['https://client.test/callback'],
      token_endpoint_auth_method: 'none',
    })
  }
  const id = randomUUID()
  const generation = await centralDb.authTransaction((tx) => lockAuthAccount(tx, username))
  await pool.query(
    'INSERT INTO oauth_grants(id,username,client_id,generation,consent_version,scope) VALUES($1,$2,$3,$4,1,$5)',
    [id, username, client_id, generation, scope],
  )
  await pool.query(
    "INSERT INTO oauth_tokens(token,token_type,username,client_id,scope,expires_at,revoked,grant_id) VALUES($1,'access',$2,$3,$4,$5,FALSE,$6)",
    [grant.token, username, client_id, scope, grant.expires_at, id],
  )
  return grant
}
const appFor = () => {
  const app = express()
  app.use(
    createOAuthRouter({
      centralDb,
      auth,
      failedLogins: createRateLimits({
        now: Date.now,
        clientIp: () => undefined,
        accountOf: () => undefined,
        uploadLimiter: accountUploadLimiter,
      }).failedLogins,
      webHost: 'https://example.test',
      loginToUserDb: async () => {},
    }),
  )
  app.use('/mcp', createMcpRouter(auth, { centralDb }))
  return app
}
const post = (app: express.Express, token: string, method: string, params: unknown = {}) =>
  request(app)
    .post('/mcp')
    .set('Authorization', `Bearer ${token}`)
    .set('Accept', 'application/json, text/event-stream')
    .send({ id: 1, jsonrpc: '2.0', method, params })
const rpc = (response: { text: string }) => {
  const line = response.text.split('\n').find((candidate) => candidate.startsWith('data: '))
  if (!line) throw new Error('Expected SSE JSON-RPC response')
  return JSON.parse(line.slice(6))
}

beforeEach(async () => {
  await pool.query(
    'TRUNCATE auth_sessions,oauth_tokens,oauth_authorization_codes,oauth_grants,oauth_clients,account_auth_state,deleted_usernames,user_accounts CASCADE',
  )
  await pool.query(
    "INSERT INTO user_accounts(username) VALUES('alice'),('bob'),('admin'),('deleted'),('expired'),('revoked')",
  )
  await centralDb.createOAuthClient({
    client_id: 'client',
    client_name: 'Synthetic Assistant',
    redirect_uris: ['https://client.test/callback'],
    token_endpoint_auth_method: 'none',
  })
  vi.clearAllMocks()
})

test('read-only discovery excludes mutations, exports, credentials, debug and unknown tools', async () => {
  const app = appFor()
  const grant = await addGrant('alice')
  const result = rpc(await post(app, grant.token, 'tools/list'))
  const names = result.result.tools.map((t: { name: string }) => t.name)
  expect(names).toContain('query_notes')
  for (const forbidden of [
    'delete_note',
    'update_note',
    'add_note',
    'export_data_dump',
    'get_user_settings',
    'query_raw_records',
    'query_audit_log',
    'sync_oura',
    'list_users',
  ]) {
    expect(names).not.toContain(forbidden)
  }
  for (const name of [
    'delete_note',
    'update_note',
    'sync_oura',
    'get_user_settings',
    'query_raw_records',
    'new_unreviewed_tool',
  ]) {
    const call = rpc(await post(app, grant.token, 'tools/call', { name, arguments: {} }))
    expect(call.error ?? call.result?.isError).toBeTruthy()
  }
})

test.each(['alice', 'bob', 'admin'])(
  'MCP analysis binds %s to token identity despite supplied username',
  async (user) => {
    const grant = await addGrant(user)
    const result = rpc(
      await post(appFor(), grant.token, 'tools/call', {
        name: 'query_notes',
        arguments: { username: 'other', from: '2026-11-01T00:00:00Z', to: '2026-11-02T00:00:00Z', tz: 'UTC' },
      }),
    )
    expect(result.result.content[0].text).toContain(`${user} private synthetic note`)
    expect(getNotesInRange).toHaveBeenCalledWith(user, expect.any(Date), expect.any(Date))
  },
)

test('revoking a connection invalidates access and refresh and leaves another user and client connected', async () => {
  const app = appFor()
  const alice = await addGrant('alice')
  const bob = await addGrant('bob')
  const other = await addGrant('alice', 'read', 'other-client')
  const refresh = {
    ...alice,
    token: 'aur_rt_alice',
    token_type: 'refresh' as const,
    parent_token: alice.token,
  }
  await pool.query(
    "INSERT INTO oauth_tokens(token,token_type,client_id,username,scope,expires_at,revoked,parent_token,grant_id) SELECT $1,'refresh',client_id,username,scope,expires_at,FALSE,token,grant_id FROM oauth_tokens WHERE token=$2",
    [refresh.token, refresh.parent_token],
  )
  const revoked = await request(app)
    .post('/oauth/connections/revoke')
    .set('Authorization', `Bearer ${await session('alice')}`)
    .send({ client_id: 'client' })
  expect(revoked.status).toBe(200)
  expect((await post(app, alice.token, 'tools/list')).status).toBe(401)
  await expect(
    refreshAccessToken({ centralDb }, { refresh_token: refresh.token, client_id: 'client' }),
  ).rejects.toThrow()
  expect((await post(app, bob.token, 'tools/list')).status).toBe(200)
  expect((await post(app, other.token, 'tools/list')).status).toBe(200)
})

test('ordinary users and administrator cannot revoke another account via body username', async () => {
  const app = appFor()
  const bob = await addGrant('bob')
  for (const user of ['alice', 'admin']) {
    const response = await request(app)
      .post('/oauth/connections/revoke')
      .set('Authorization', `Bearer ${await session(user)}`)
      .send({ client_id: 'client', username: 'bob' })
    expect(response.status).toBe(400)
    await request(app)
      .post('/oauth/connections/revoke')
      .set('Authorization', `Bearer ${await session(user)}`)
      .send({ client_id: 'client' })
      .expect(200)
    expect((await post(app, bob.token, 'tools/list')).status).toBe(200)
  }
  await request(app).post('/oauth/connections/revoke').send({ client_id: 'client' }).expect(401)
})

test('token revocation endpoint requires possession of a matching connection token', async () => {
  const app = appFor()
  const alice = await addGrant('alice')
  await request(app).post('/revoke').type('form').send({ token: alice.token, client_id: 'other' }).expect(200)
  expect((await post(app, alice.token, 'tools/list')).status).toBe(200)
  await request(app)
    .post('/revoke')
    .type('form')
    .send({ token: alice.token, client_id: 'client' })
    .expect(200)
  expect((await post(app, alice.token, 'tools/list')).status).toBe(401)
})

test('connection listing is bound to browser identity', async () => {
  const app = appFor()
  await addGrant('alice', 'read', 'alice-client')
  await addGrant('bob', 'read', 'bob-client')
  const response = await request(app)
    .get('/oauth/connections?username=bob')
    .set('Authorization', `Bearer ${await session('alice')}`)
  expect(response.body.connections).toEqual([
    { client_id: 'alice-client', client_name: 'Synthetic Assistant', scope: 'read' },
  ])
})

test('unscoped grants require reconsent; unknown scopes and expired/revoked tokens fail closed', async () => {
  const legacy = await addGrant('alice', null)
  expect(await validateAccessIdentity({ centralDb }, legacy.token)).toBeNull()
  await pool.query('DELETE FROM oauth_tokens WHERE token=$1', [legacy.token])
  for (const scope of ['', 'admin', 'write', 'read delete']) {
    const grant = await addGrant('alice', scope)
    expect((await post(appFor(), grant.token, 'tools/list')).status).toBe(401)
    await pool.query('DELETE FROM oauth_tokens WHERE token=$1', [grant.token])
  }
  const expired = await addGrant('expired')
  await pool.query("UPDATE oauth_tokens SET expires_at=NOW()-INTERVAL '1 second' WHERE token=$1", [
    expired.token,
  ])
  const revoked = await addGrant('revoked')
  await pool.query('UPDATE oauth_tokens SET revoked=TRUE WHERE token=$1', [revoked.token])
  for (const grant of [expired, revoked]) {
    expect((await post(appFor(), grant.token, 'tools/list')).status).toBe(401)
  }
})

test('full-access connector can mutate while read-only connector cannot', async () => {
  const app = appFor()
  const read = await addGrant('alice')
  const write = await addGrant('bob', 'read write')
  const params = {
    name: 'add_note',
    arguments: {
      entity_type: 'time',
      start_time: '2026-11-01T00:00:00Z',
      content: 'Synthetic note',
      username: 'alice',
    },
  }
  const denied = rpc(await post(app, read.token, 'tools/call', params))
  expect(denied.error ?? denied.result?.isError).toBeTruthy()
  expect(addNote).not.toHaveBeenCalled()
  const result = rpc(await post(app, write.token, 'tools/call', params))
  expect(result.result.content[0].text).toContain('bob')
  expect(addNote).toHaveBeenCalledWith('bob', expect.objectContaining({ content: 'Synthetic note' }))
})

test('authorization form defaults to read-only and write permission requires explicit selection', async () => {
  const app = appFor()
  const params = {
    client_id: 'client',
    redirect_uri: 'https://client.test/callback',
    state: 'state',
    code_challenge: 'challenge',
    code_challenge_method: 'S256',
  }
  const page = await request(app).get('/authorize').query(params)
  expect(page.status).toBe(200)
  expect(page.text).toContain('Synthetic Assistant')
  expect(page.text).toContain('private Journal text')
  expect(page.text).not.toContain('value="yes" checked')
  for (const [write_access, scope] of [
    [undefined, 'read'],
    ['yes', 'read write'],
  ]) {
    const response = await request(app)
      .post('/authorize')
      .type('form')
      .send({
        ...params,
        username: 'alice',
        password: 'synthetic-fixture',
        consent: 'authorize',
        ...(write_access ? { write_access } : {}),
      })
      .expect(302)
    expect(
      (
        await pool.query('SELECT scope FROM oauth_authorization_codes WHERE code=$1', [
          new URL(response.headers.location).searchParams.get('code'),
        ])
      ).rows[0]?.scope,
    ).toBe(scope)
  }
})

test('refresh preserves read scope and racing revocation leaves no live reissued tokens', async () => {
  const access = await addGrant('alice')
  const refresh = {
    ...access,
    token: 'aur_rt_alice',
    token_type: 'refresh' as const,
    parent_token: access.token,
  }
  await pool.query(
    "INSERT INTO oauth_tokens(token,token_type,client_id,username,scope,expires_at,revoked,parent_token,grant_id) SELECT $1,'refresh',client_id,username,scope,expires_at,FALSE,token,grant_id FROM oauth_tokens WHERE token=$2",
    [refresh.token, refresh.parent_token],
  )
  const [refreshResult] = await Promise.allSettled([
    refreshAccessToken({ centralDb }, { refresh_token: refresh.token, client_id: 'client' }),
    revokeConnection({ centralDb }, 'alice', 'client'),
  ])
  if (refreshResult.status === 'rejected') return
  const tokens = refreshResult.value!
  expect(tokens.scope).toBe('read')
  expect(
    (await pool.query('SELECT scope FROM oauth_tokens WHERE token=$1', [tokens.access_token])).rows[0]?.scope,
  ).toBe('read')
  expect(await validateAccessIdentity({ centralDb }, tokens.access_token)).toBeNull()
  expect(await centralDb.getOAuthToken(tokens.refresh_token)).toBeNull()
})

test('deleted browser tokens cannot list or revoke remaining connection records', async () => {
  const app = appFor()
  await addGrant('deleted')
  const header = `Bearer ${await session('deleted')}`
  await pool.query("INSERT INTO deleted_usernames(username,deleted_by) VALUES('deleted','admin')")
  await request(app).get('/oauth/connections').set('Authorization', header).expect(401)
  await request(app)
    .post('/oauth/connections/revoke')
    .set('Authorization', header)
    .send({ client_id: 'client' })
    .expect(401)
})

test('read-only analysis suppresses provider auto-sync while full-access requests preserve it', async () => {
  const sync = { syncOuraIfNeeded: vi.fn() } as unknown as SyncProvider
  const app = express().use('/mcp', createMcpRouter(auth, { centralDb, sync }))
  const read = await addGrant('alice')
  const write = await addGrant('bob', 'read write')
  for (const grant of [read, write]) {
    await post(app, grant.token, 'tools/call', {
      name: 'get_daily_summary',
      arguments: { date: '2026-11-01', tz: 'UTC' },
    })
  }
  expect(getDailySummary).toHaveBeenNthCalledWith(1, 'alice', expect.any(Date), undefined, 'UTC')
  expect(getDailySummary).toHaveBeenNthCalledWith(2, 'bob', expect.any(Date), sync, 'UTC')
})

test('token scope tampering cannot elevate consent or survive refresh; missing consent requires reconnect', async () => {
  const access = await addGrant('alice')
  await pool.query("UPDATE oauth_tokens SET scope='read write' WHERE token=$1", [access.token])
  expect(await validateAccessIdentity({ centralDb }, access.token)).toBeNull()
  await pool.query(
    "INSERT INTO oauth_tokens(token,token_type,client_id,username,scope,expires_at,revoked,grant_id) SELECT 'aur_rt_tampered','refresh',client_id,username,scope,expires_at,FALSE,grant_id FROM oauth_tokens WHERE token=$1",
    [access.token],
  )
  await expect(
    refreshAccessToken({ centralDb }, { refresh_token: 'aur_rt_tampered', client_id: 'client' }),
  ).rejects.toThrow()
  await pool.query('UPDATE oauth_grants SET scope=NULL WHERE username=$1', ['alice'])
  await pool.query("UPDATE oauth_tokens SET scope='read' WHERE username=$1", ['alice'])
  expect(await validateAccessIdentity({ centralDb }, access.token)).toBeNull()
  await expect(
    refreshAccessToken({ centralDb }, { refresh_token: 'aur_rt_tampered', client_id: 'client' }),
  ).rejects.toThrow('reconnect')
  const response = await request(appFor())
    .get('/oauth/connections')
    .set('Authorization', `Bearer ${await session('alice')}`)
  expect(response.body.connections).toEqual([
    { client_id: 'client', client_name: 'Synthetic Assistant', scope: null },
  ])
})

const issueConnector = async () => {
  const verifier = 'synthetic-connector-pkce-verifier-for-reconnection'
  const code = await createAuthorizationCode(
    { centralDb },
    {
      username: 'alice',
      client_id: 'client',
      generation: await centralDb.getAuthGeneration('alice'),
      redirect_uri: 'https://client.test/callback',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    },
  )
  return exchangeAuthorizationCode(
    { centralDb },
    { client_id: 'client', redirect_uri: 'https://client.test/callback', code, code_verifier: verifier },
  )
}

test.each(['rotated', 'revoked', 'expired'] as const)(
  'a %s token cannot disconnect a newly consented grant',
  async (kind) => {
    const old = await issueConnector()
    if (kind === 'rotated') {
      await refreshAccessToken({ centralDb }, { client_id: 'client', refresh_token: old.refresh_token })
    }
    if (kind === 'revoked') await revokeConnection({ centralDb }, 'alice', 'client')
    if (kind === 'expired') {
      await pool.query("UPDATE oauth_tokens SET expires_at=NOW()-INTERVAL '1 second' WHERE token=ANY($1)", [
        [old.access_token, old.refresh_token],
      ])
    }
    const current = await issueConnector()
    for (const token of [old.access_token, old.refresh_token]) {
      await request(appFor()).post('/revoke').type('form').send({ token, client_id: 'client' }).expect(200)
      expect(await validateAccessIdentity({ centralDb }, current.access_token)).toEqual({
        username: 'alice',
        scope: 'read',
      })
    }
  },
)

test('a current token revokes only its grant family and leaves a separate consent intact', async () => {
  const first = await issueConnector(),
    second = await issueConnector()
  await request(appFor())
    .post('/revoke')
    .type('form')
    .send({ token: first.access_token, client_id: 'client' })
    .expect(200)
  expect(await validateAccessIdentity({ centralDb }, first.access_token)).toBeNull()
  await expect(
    refreshAccessToken({ centralDb }, { client_id: 'client', refresh_token: first.refresh_token }),
  ).rejects.toThrow()
  expect(await validateAccessIdentity({ centralDb }, second.access_token)).toEqual({
    username: 'alice',
    scope: 'read',
  })
})

test('connector discovery advertises scoped authorization and token revocation', async () => {
  const response = await request(appFor()).get('/.well-known/oauth-authorization-server').expect(200)
  expect(response.body).toMatchObject({
    revocation_endpoint: 'https://example.test/revoke',
    scopes_supported: ['read', 'write'],
  })
})
