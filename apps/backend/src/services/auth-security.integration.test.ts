import express from 'express'
import { createHash, randomUUID } from 'node:crypto'
import pg from 'pg'
import format from 'pg-format'
import supertest from 'supertest'
import { beforeAll, beforeEach, afterAll, describe, expect, test, vi } from 'vitest'

import { createAuthMiddleware } from '../api/middleware.ts'
import { createAuth, createPersistentAuth, authenticate } from '../auth.ts'
import { closeAllUserPools, _setDbForUser } from '../db/connection.ts'
import { withTransaction } from '../db/pool.ts'
import { httpError } from '../http-error.ts'
import { createMcpRouter } from '../mcp.ts'
import { createOAuthRouter } from '../routes/oauth-router.ts'
import { createResourcesRouter } from '../routes/resources-router.ts'
import { createTestDatabase, type TestDatabase } from '../test/db-test-helper.ts'
import { CREATE_AUTH_TABLES } from './central-auth-sessions.ts'
import { closeCentralDb, createCentralDb } from './central-db.ts'
import { ALTER_OIDC_FLOWS_COLUMNS } from './central-oidc.ts'
import { createJournalEntry } from './journal.ts'
import {
  createAuthorizationCode,
  exchangeAuthorizationCode,
  refreshAccessToken,
  validateAccessToken,
} from './oauth.ts'
import { createOidcService } from './oidc.ts'

describe('durable authentication boundaries in PostgreSQL', () => {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12)
  const alice = `auth_a_${suffix}`,
    bob = `auth_b_${suffix}`
  let database: TestDatabase
  let userDatabase: TestDatabase
  let pool: pg.Pool
  const statements: string[] = []
  const db = createCentralDb({
    getClient: async () => pool,
    withTransaction: (fn) =>
      withTransaction(pool, (tx) =>
        fn({
          query: (text, params) => {
            statements.push(text)
            return tx.query(text, params)
          },
        }),
      ),
  })
  const deps = { centralDb: db }
  const verifier = 'synthetic-code-verifier-long-enough-for-pkce'
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  let client: string
  beforeAll(async () => {
    database = await createTestDatabase('empty')
    userDatabase = await createTestDatabase()
    const uri = new URL(database.uri)
    for (const [name, value] of Object.entries({
      PGHOST: uri.hostname,
      PGPORT: uri.port,
      PGUSER: decodeURIComponent(uri.username),
      PGPASSWORD: decodeURIComponent(uri.password),
      CENTRAL_DB: uri.pathname.slice(1),
    })) {
      vi.stubEnv(name, value)
    }
    pool = new pg.Pool({
      connectionString: database.uri,
      max: 12,
      application_name: `auth_security_${suffix}`,
    })
    _setDbForUser(alice, new pg.Pool({ connectionString: userDatabase.uri, max: 5 }))
    await db.initializeCentralDb()
  })
  beforeEach(async () => {
    await pool.query(
      'TRUNCATE oidc_codes,oidc_flows,oidc_links,oidc_providers,auth_sessions,oauth_tokens,oauth_authorization_codes,oauth_grants,oauth_clients,account_auth_state,account_email_tokens,deleted_usernames,user_accounts CASCADE',
    )
    await pool.query(
      `DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${alice}') THEN CREATE ROLE ${alice} LOGIN PASSWORD 'before'; END IF; END $$`,
    )
    await pool.query(`ALTER ROLE ${alice} PASSWORD 'before'`)
    await pool.query(
      `INSERT INTO user_accounts(username,email,email_verified_at) VALUES('${alice}','alice@example.invalid',NOW()),('${bob}','bob@example.invalid',NOW())`,
    )
    client = randomUUID()
    await db.createOAuthClient({
      client_id: client,
      client_name: 'Synthetic client',
      redirect_uris: ['https://client.invalid/callback'],
      token_endpoint_auth_method: 'none',
    })
  })
  afterAll(async () => {
    await closeAllUserPools()
    await closeCentralDb()
    await pool.query(`DROP ROLE IF EXISTS "${alice}"`)
    await pool.end()
    await database.drop()
    await userDatabase.drop()
    vi.unstubAllEnvs()
  }, 60000)
  const code = async (user = alice, generation?: number) =>
    createAuthorizationCode(deps, {
      client_id: client,
      username: user,
      generation: generation ?? (await db.getAuthGeneration(user)),
      redirect_uri: 'https://client.invalid/callback',
      code_challenge: challenge,
      code_challenge_method: 'S256',
    })
  const exchange = (value: string, clientId = client, proof = verifier) =>
    exchangeAuthorizationCode(deps, {
      code: value,
      client_id: clientId,
      redirect_uri: 'https://client.invalid/callback',
      code_verifier: proof,
    })
  const pair = async () => exchange(await code())
  const session = async (user = alice) => db.issueSession(user, await db.getAuthGeneration(user))
  const resetLink = async () => {
    const hash = randomUUID()
    await db.issueAccountEmailToken({
      token_hash: hash,
      username: alice,
      purpose: 'reset',
      email: 'alice@example.invalid',
      expires_at: new Date(Date.now() + 60000),
    })
    return hash
  }
  const raced = async <T>(actions: Array<() => Promise<T>>) => {
    const blocker = await pool.connect()
    await blocker.query('BEGIN')
    await blocker.query(`SELECT 1 FROM account_auth_state WHERE username='${alice}' FOR UPDATE`)
    const pending = Promise.allSettled(actions.map((action) => action()))
    try {
      await expect
        .poll(async () =>
          Number(
            (
              await pool.query(
                "SELECT count(*) AS n FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock'",
                [`auth_security_${suffix}`],
              )
            ).rows[0].n,
          ),
        )
        .toBe(actions.length)
    } finally {
      await blocker.query('COMMIT')
      blocker.release()
      await pending
    }
    return pending
  }
  test('pending reset blocks code exchange and refresh under grant locks, and recovery preserves mandatory password completion', async () => {
    const existing = await pair()
    const issuedCode = await code()
    await pool.query('UPDATE user_accounts SET password_reset_id=$2 WHERE username=$1', [alice, randomUUID()])
    await expect(exchange(issuedCode)).rejects.toThrow('Change your password')
    await expect(
      refreshAccessToken(deps, { refresh_token: existing.refresh_token, client_id: client }),
    ).rejects.toThrow('Change your password')
    expect(await validateAccessToken(deps, existing.access_token)).toBeNull()
    const recovery = await resetLink()
    expect(await db.completeAuthRecovery(recovery)).toBeNull()
    expect(await db.completeAuthRecovery(recovery, 'synthetic recovery password')).toMatchObject({
      username: alice,
    })
    expect(await db.getPasswordResetId(alice)).not.toBeNull()
    expect(await validateAccessToken(deps, existing.access_token)).toBeNull()
  })

  test('legacy AES and unknown sessions fail closed; session storage contains only hashes', async () => {
    const auth = createPersistentAuth(db)
    expect(
      await authenticate(auth, createAuth('0123456789abcdef0123456789abcdef').createToken(alice)),
    ).toBeNull()
    const token = await session()
    expect(await authenticate(auth, token)).toBe(alice)
    const rows = await pool.query('SELECT token_hash FROM auth_sessions')
    expect(rows.rows[0].token_hash).not.toBe(token)
    expect(rows.rows[0].token_hash).toMatch(/^[a-f0-9]{64}$/)
  })
  test('logout revokes only current session and survives a new service instance', async () => {
    const first = await session(),
      other = await session(),
      bobSession = await session(bob)
    await db.revokeSession(first)
    await db.revokeSession(first)
    const fresh = createCentralDb({
      getClient: async () => pool,
      withTransaction: (fn) => withTransaction(pool, fn),
    })
    expect(await fresh.resolveSession(first)).toBeNull()
    expect(await fresh.resolveSession(other)).toBe(alice)
    expect(await fresh.resolveSession(bobSession)).toBe(bob)
  })
  test('refresh race across independent connections has exactly one successor pair', async () => {
    const original = await pair()
    const results = await raced([
      () => refreshAccessToken(deps, { refresh_token: original.refresh_token, client_id: client }),
      () => refreshAccessToken(deps, { refresh_token: original.refresh_token, client_id: client }),
    ])
    expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
    expect(await validateAccessToken(deps, original.access_token)).toBeNull()
    const counts = await pool.query(
      'SELECT token_type,count(*)::int AS n FROM oauth_tokens WHERE revoked=FALSE GROUP BY token_type',
    )
    expect(counts.rows).toEqual(
      expect.arrayContaining([
        { token_type: 'access', n: 1 },
        { token_type: 'refresh', n: 1 },
      ]),
    )
  })
  test('authorization-code race consumes once, while wrong verifier/client cannot consume it', async () => {
    const value = await code()
    await expect(exchange(value, client, 'wrong')).rejects.toThrow()
    await expect(exchange(value, 'foreign')).rejects.toThrow()
    const results = await raced([() => exchange(value), () => exchange(value)])
    expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
    expect((await pool.query('SELECT count(*)::int AS n FROM oauth_tokens')).rows[0].n).toBe(2)
  })
  test('failure between successor inserts rolls back old refresh consumption and parent revocation', async () => {
    const original = await pair()
    await pool.query(`CREATE OR REPLACE FUNCTION auth_fail_refresh() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.token_type='refresh' THEN RAISE EXCEPTION 'synthetic pair failure'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER auth_fail_refresh BEFORE INSERT ON oauth_tokens FOR EACH ROW EXECUTE FUNCTION auth_fail_refresh()`)
    try {
      await expect(
        refreshAccessToken(deps, { refresh_token: original.refresh_token, client_id: client }),
      ).rejects.toThrow('synthetic pair failure')
    } finally {
      await pool.query('DROP TRIGGER auth_fail_refresh ON oauth_tokens')
    }
    expect(await validateAccessToken(deps, original.access_token)).toBe(alice)
    const replacement = await refreshAccessToken(deps, {
      refresh_token: original.refresh_token,
      client_id: client,
    })
    expect(await validateAccessToken(deps, replacement.access_token)).toBe(alice)
  })
  test('code pair insertion failure preserves code for valid retry', async () => {
    const value = await code()
    await pool.query(
      `CREATE TRIGGER auth_fail_refresh BEFORE INSERT ON oauth_tokens FOR EACH ROW EXECUTE FUNCTION auth_fail_refresh()`,
    )
    try {
      await expect(exchange(value)).rejects.toThrow('synthetic pair failure')
    } finally {
      await pool.query('DROP TRIGGER auth_fail_refresh ON oauth_tokens')
    }
    expect((await exchange(value)).access_token).toMatch(/^aur_at_/)
  })
  test('reset atomically replaces password, sessions, grants and outstanding codes; other account unaffected', async () => {
    const old = await session(),
      bobSession = await session(bob),
      oauth = await pair(),
      pending = await code(),
      hash = await resetLink()
    const result = await db.completeAuthRecovery(hash, 'after')
    const passwordStatement = statements.findLast((text) => text.startsWith('ALTER ROLE '))!
    expect(passwordStatement).toContain('SCRAM-SHA-256$')
    expect(passwordStatement).not.toContain('after')
    expect(result).not.toBeNull()
    expect(await db.resolveSession(old)).toBeNull()
    expect(await db.resolveSession(result!.token)).toBe(alice)
    expect(await db.resolveSession(bobSession)).toBe(bob)
    expect(await validateAccessToken(deps, oauth.access_token)).toBeNull()
    await expect(
      refreshAccessToken(deps, { refresh_token: oauth.refresh_token, client_id: client }),
    ).rejects.toThrow()
    await expect(exchange(pending)).rejects.toThrow()
    expect(await db.completeAuthRecovery(hash, 'again')).toBeNull()
    const loginUri = new URL(database.uri)
    loginUri.username = alice
    loginUri.password = 'after'
    const login = new pg.Client({ connectionString: loginUri.toString() })
    await login.connect()
    await login.end()
  })
  test.each(['reserved', 'invalid'])(
    'recovery refuses a %s target before mutating role, token or authentication state',
    async (kind) => {
      const username = kind === 'reserved' ? 'root' : `1invalid_${suffix}`
      // Only create a synthetic role in the disposable PostgreSQL test container.
      expect((await pool.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [username])).rowCount).toBe(0)
      await pool.query(format('CREATE ROLE %I LOGIN PASSWORD %L', username, 'synthetic-before'))
      try {
        await pool.query('INSERT INTO user_accounts(username,email,email_verified_at) VALUES($1,$2,NOW())', [
          username,
          'legacy@example.invalid',
        ])
        const tokenHash = randomUUID()
        await db.issueAccountEmailToken({
          token_hash: tokenHash,
          username,
          purpose: 'reset',
          email: 'legacy@example.invalid',
          expires_at: new Date(Date.now() + 60000),
        })
        // A legacy recovery link can predate the authentication-state table.
        await pool.query('DELETE FROM account_auth_state WHERE username=$1', [username])
        const originalPassword = (
          await pool.query('SELECT rolpassword FROM pg_authid WHERE rolname=$1', [username])
        ).rows[0].rolpassword
        expect(await db.completeAuthRecovery(tokenHash, 'synthetic-after')).toBeNull()
        expect(
          (
            await pool.query('SELECT count(*)::int AS n FROM account_auth_state WHERE username=$1', [
              username,
            ])
          ).rows[0].n,
        ).toBe(0)
        const existing = await db.issueSession(username, 0)
        expect(await db.completeAuthRecovery(tokenHash, 'synthetic-after')).toBeNull()
        expect(await db.resolveSession(existing)).toBe(username)
        expect(await db.getAuthGeneration(username)).toBe(0)
        expect(
          (await pool.query('SELECT used_at FROM account_email_tokens WHERE token_hash=$1', [tokenHash]))
            .rows[0].used_at,
        ).toBeNull()
        expect(
          (await pool.query('SELECT rolpassword FROM pg_authid WHERE rolname=$1', [username])).rows[0]
            .rolpassword,
        ).toBe(originalPassword)
      } finally {
        await pool.query(format('DROP ROLE %I', username))
      }
    },
  )
  test('failed OAuth credentials persist no arbitrary account state; snapshots still fence a concurrent reset', async () => {
    const username = `missing_${suffix}`
    const app = express().use(
      createOAuthRouter({
        centralDb: db,
        failedLogins: {
          begin: () => ({ allowed: true, inconclusive: () => {}, succeeded: () => {} }),
        } as never,
        loginToUserDb: async () => {
          throw new Error('password authentication failed for user')
        },
        webHost: 'https://aurboda.invalid',
      }),
    )
    const response = await supertest(app).post('/authorize').type('form').send({
      consent: 'authorize',
      client_id: client,
      redirect_uri: 'https://client.invalid/callback',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      username,
      password: 'synthetic-wrong',
    })
    expect(response.text).toContain('Invalid username or password')
    expect(
      (await pool.query('SELECT count(*)::int AS n FROM account_auth_state WHERE username=$1', [username]))
        .rows[0].n,
    ).toBe(0)
    const generation = await db.getAuthGeneration(alice)
    expect(
      (await pool.query('SELECT count(*)::int AS n FROM account_auth_state WHERE username=$1', [alice]))
        .rows[0].n,
    ).toBe(0)
    await db.completeAuthRecovery(await resetLink(), 'after')
    await expect(code(alice, generation)).rejects.toThrow('Authentication expired')
    await expect(db.issueSession(alice, generation)).rejects.toThrow('unauthenticated')
  })
  test('failure after ALTER ROLE rolls back password, recovery token, session and generation together', async () => {
    const old = await session(),
      hash = await resetLink()
    const before = (await pool.query(`SELECT rolpassword FROM pg_authid WHERE rolname='${alice}'`)).rows[0]
      .rolpassword
    await pool.query(`CREATE OR REPLACE FUNCTION auth_fail_session() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic session failure'; END $$;
      CREATE TRIGGER auth_fail_session BEFORE INSERT ON auth_sessions FOR EACH ROW EXECUTE FUNCTION auth_fail_session()`)
    try {
      await expect(db.completeAuthRecovery(hash, 'after')).rejects.toThrow('synthetic session failure')
    } finally {
      await pool.query('DROP TRIGGER auth_fail_session ON auth_sessions')
    }
    expect(
      (await pool.query(`SELECT rolpassword FROM pg_authid WHERE rolname='${alice}'`)).rows[0].rolpassword,
    ).toBe(before)
    expect(await db.resolveSession(old)).toBe(alice)
    expect(await db.getAuthGeneration(alice)).toBe(0)
    expect(await db.completeAuthRecovery(hash, 'after')).not.toBeNull()
  })
  test('delayed password/passkey/OIDC proofs and OAuth consent cannot upgrade across reset', async () => {
    const generation = await db.getAuthGeneration(alice)
    await db.completeAuthRecovery(await resetLink())
    await expect(db.issueSession(alice, generation)).rejects.toThrow('unauthenticated')
    await expect(code(alice, generation)).rejects.toThrow('Authentication expired')
  })
  test('logout wins against delayed parent mint; a child committed first is independent', async () => {
    const old = await session(),
      generation = await db.getAuthGeneration(alice)
    const child = await db.issueSession(alice, generation, old)
    await db.revokeSession(old)
    await expect(db.issueSession(alice, generation, old)).rejects.toThrow('unauthenticated')
    expect(await db.resolveSession(child)).toBe(alice)
  })
  test('grant ownership isolation and revoke prevent access, refresh and pending exchange', async () => {
    const original = await pair(),
      pending = await code(),
      grants = await db.listConnectedGrants(alice)
    expect(await db.listConnectedGrants(bob)).toEqual([])
    expect(await db.revokeConnectedGrant(bob, grants[0].id)).toBe(false)
    for (const grant of grants) await db.revokeConnectedGrant(alice, grant.id)
    expect(await validateAccessToken(deps, original.access_token)).toBeNull()
    await expect(
      refreshAccessToken(deps, { refresh_token: original.refresh_token, client_id: client }),
    ).rejects.toThrow()
    await expect(exchange(pending)).rejects.toThrow()
  })
  test('refresh/revoke serialization leaves no valid successor after revocation commits', async () => {
    const original = await pair(),
      grant = (await db.listConnectedGrants(alice))[0]
    const results = await Promise.allSettled([
      refreshAccessToken(deps, { refresh_token: original.refresh_token, client_id: client }),
      db.revokeConnectedGrant(alice, grant.id),
    ])
    for (const result of results) {
      if (result.status === 'fulfilled' && typeof result.value === 'object') {
        expect(await validateAccessToken(deps, result.value.access_token)).toBeNull()
      }
    }
    expect(await validateAccessToken(deps, original.access_token)).toBeNull()
  })
  test('migration repeated preserves live sessions and revocations, and grantless legacy OAuth is rejected', async () => {
    const live = await session(),
      revoked = await session()
    await db.revokeSession(revoked)
    await pool.query(CREATE_AUTH_TABLES)
    await pool.query(CREATE_AUTH_TABLES)
    expect(await db.resolveSession(live)).toBe(alice)
    expect(await db.resolveSession(revoked)).toBeNull()
    await db.saveOAuthToken({
      token: 'aur_at_legacy',
      token_type: 'access',
      username: alice,
      client_id: client,
      expires_at: new Date(Date.now() + 60000),
      revoked: false,
      parent_token: null,
      created_at: new Date(),
    })
    expect(await validateAccessToken(deps, 'aur_at_legacy')).toBeNull()
  })
  test('deleted username cannot resurrect a retained session or delayed proof', async () => {
    const old = await session()
    await db.reserveDeletedUsername(alice, 'test')
    expect(await db.resolveSession(old)).toBeNull()
    await expect(db.issueSession(alice, 0)).rejects.toThrow('unauthenticated')
    await expect(code()).rejects.toThrow('unauthenticated')
  })
  test('database failure cannot validate a persistent credential', async () => {
    const broken = createPersistentAuth({
      ...db,
      resolveSession: async () => {
        throw new Error('offline')
      },
    })
    await expect(authenticate(broken, await session())).rejects.toThrow('offline')
  })

  test('invalid, expired and foreign OAuth credentials retain their denial boundaries', async () => {
    await expect(exchange('unknown')).rejects.toThrow()
    const value = await code()
    await expect(
      exchangeAuthorizationCode(deps, {
        code: value,
        client_id: client,
        redirect_uri: 'https://wrong.invalid',
        code_verifier: verifier,
      }),
    ).rejects.toThrow()
    await pool.query(
      "UPDATE oauth_authorization_codes SET expires_at=NOW()-INTERVAL '1 second' WHERE code=$1",
      [value],
    )
    await expect(exchange(value)).rejects.toThrow()
    const original = await pair()
    expect(await validateAccessToken(deps, original.refresh_token)).toBeNull()
    expect(await validateAccessToken(deps, 'aur_at_unknown')).toBeNull()
    await expect(refreshAccessToken(deps, { refresh_token: 'unknown', client_id: client })).rejects.toThrow()
    await expect(
      refreshAccessToken(deps, { refresh_token: original.refresh_token, client_id: 'foreign' }),
    ).rejects.toThrow()
    expect(await validateAccessToken(deps, original.access_token)).toBe(alice)
    await pool.query("UPDATE oauth_tokens SET expires_at=NOW()-INTERVAL '1 second' WHERE token=$1", [
      original.refresh_token,
    ])
    await expect(
      refreshAccessToken(deps, { refresh_token: original.refresh_token, client_id: client }),
    ).rejects.toThrow()
    await pool.query("UPDATE oauth_tokens SET expires_at=NOW()-INTERVAL '1 second' WHERE token=$1", [
      original.access_token,
    ])
    expect(await validateAccessToken(deps, original.access_token)).toBeNull()
  })
  const httpApp = () => {
    const app = express()
    const auth = createPersistentAuth(db)
    const middleware = createAuthMiddleware(auth, httpError(401, 'Unauthorized'), db.getPasswordResetId)
    app.use(express.json())
    app.get('/private', middleware, (_req, res) => res.json({ success: true }))
    app.use('/resources', createResourcesRouter(middleware, db, 'http://localhost'))
    app.use('/mcp', createMcpRouter(auth, { centralDb: db }))
    app.use(
      (
        error: { status?: number },
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction,
      ) => res.status(error.status ?? 500).json({ success: false }),
    )
    return app
  }
  const journalCall = (app: ReturnType<typeof httpApp>, token: string) =>
    supertest(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${token}`)
      .set('Accept', 'application/json, text/event-stream')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'list_journal_entries', arguments: {} },
      })
  test('actual private Journal MCP, REST and retained Resources cookies reject reset sessions', async () => {
    await createJournalEntry(alice, {
      area_id: null,
      tags: [],
      favorite: false,
      pinned: false,
      resurface: true,
      links: [],
      workbook: null,
      occurred_at: new Date().toISOString(),
      title: 'Synthetic private journal',
      content: 'Synthetic privacy fixture',
    })
    const token = await session(),
      app = httpApp(),
      bearer = `Bearer ${token}`
    await supertest(app).get('/private').set('Authorization', bearer).expect(200)
    const before = await journalCall(app, token).expect(200)
    expect(before.text).toContain('Synthetic private journal')
    const resources = await supertest(app).post('/resources/session').set('Authorization', bearer).expect(200)
    const resourceCookie = resources.headers['set-cookie'][0].split(';')[0]
    const missing = randomUUID()
    await supertest(app).get(`/resources/items/${missing}/content`).set('Cookie', resourceCookie).expect(404)
    const reset = await db.completeAuthRecovery(await resetLink(), 'after')
    await supertest(app).get('/private').set('Authorization', bearer).expect(401)
    await journalCall(app, token).expect(401)
    await supertest(app).get(`/resources/items/${missing}/content`).set('Cookie', resourceCookie).expect(401)
    expect((await journalCall(app, reset!.token).expect(200)).text).toContain('Synthetic private journal')
    await db.revokeSession(reset!.token)
    await journalCall(app, reset!.token).expect(401)
  })
  test('OAuth revoked grant rejects actual Journal MCP call and never gains REST access', async () => {
    const original = await pair(),
      app = httpApp()
    expect((await journalCall(app, original.access_token).expect(200)).text).toContain(
      'Synthetic private journal',
    )
    await supertest(app).get('/private').set('Authorization', `Bearer ${original.access_token}`).expect(401)
    await db.revokeConnectedGrant(alice, (await db.listConnectedGrants(alice))[0].id)
    await journalCall(app, original.access_token).expect(401)
  })

  test('revocation between HTTP authentication and actual MCP callback prevents Journal disclosure', async () => {
    const token = await session()
    let checks = 0
    const auth = createPersistentAuth({
      ...db,
      resolveSession: async (value) => {
        if (++checks === 2) await db.revokeSession(token)
        return db.resolveSession(value)
      },
    })
    const app = express().use('/mcp', createMcpRouter(auth, { centralDb: db }))
    const response = await journalCall(app, token).expect(200)
    expect(checks).toBeGreaterThanOrEqual(2)
    expect(response.text).toContain('Authorization expired')
    expect(response.text).not.toContain('Synthetic private journal')
  })
  const oidcFixture = async (pauseLookup?: () => Promise<void>) => {
    await db.insertOidcProvider({
      id: 'review',
      display_name: 'Synthetic identity',
      issuer: 'https://identity.invalid',
      client_id: 'synthetic',
      client_secret: 'synthetic',
      allowed_email_domains: [],
      allow_signup: true,
      preset: null,
      enabled: true,
    })
    await db.insertOidcLink({
      provider_id: 'review',
      issuer: 'https://identity.invalid',
      subject: 'synthetic-subject',
      username: alice,
      email: 'alice@example.invalid',
    })
    const service = createOidcService({
      discardAccount: async () => {},
      audit: async () => {},
      store: {
        ...db,
        getOidcLinkBySubject: async (issuer, subject) => {
          if (pauseLookup) await pauseLookup()
          return db.getOidcLinkBySubject(issuer, subject)
        },
      },
      discover: async () => ({
        authorizationUrl: async ({ state }) => `https://identity.invalid/authorize?state=${state}`,
        exchange: async () => ({ iss: 'https://identity.invalid', sub: 'synthetic-subject' }),
      }),
      invitationAuth: { validateInvitationToken: () => ({ valid: true }) } as never,
      createAccount: async () => {
        throw new Error('Unexpected signup')
      },
      usernameTaken: async () => false,
      loginMethods: async () => 2,
      createSessionToken: db.issueSession,
      redirectUri: 'https://app.invalid/oidc/callback',
      webHost: 'https://app.invalid',
    })
    const start = async () => {
      const result = await service.start('review', { intent: 'login' })
      if (!result.ok) throw new Error('Synthetic OIDC start failed')
      const state = new URL(result.authorization_url).searchParams.get('state')!
      return {
        result,
        state,
        callback: () => service.callback(new URLSearchParams({ state, code: 'synthetic-provider-code' })),
      }
    }
    return { service, start }
  }
  test('OIDC provider proof paused at account lookup cannot adopt a post-reset generation', async () => {
    let reached!: () => void, release!: () => void
    const atLookup = new Promise<void>((resolve) => {
      reached = resolve
    })
    const resume = new Promise<void>((resolve) => {
      release = resolve
    })
    let first = true
    const { service, start } = await oidcFixture(async () => {
      if (first) {
        first = false
        reached()
        await resume
      }
    })
    const flow = await start()
    const callback = flow.callback()
    await atLookup
    await db.completeAuthRecovery(await resetLink(), 'after')
    release()
    const location = await callback
    expect(location).toContain('oidc_error=expired')
    expect((await pool.query("SELECT 1 FROM oidc_codes WHERE kind='login'")).rows).toHaveLength(0)
    const fresh = await start()
    const freshLocation = await fresh.callback()
    const oidcCode = new URL(freshLocation).hash.slice('#code='.length)
    const authResult = await service.exchange(oidcCode, fresh.result.verifier)
    expect(authResult.ok).toBe(true)
  })
  test('OIDC code already issued before reset and legacy flows remain unusable', async () => {
    const { service, start } = await oidcFixture()
    const flow = await start(),
      location = await flow.callback()
    const oldOidcCode = new URL(location).hash.slice('#code='.length)
    await db.completeAuthRecovery(await resetLink(), 'after')
    await expect(service.exchange(oldOidcCode, flow.result.verifier)).rejects.toThrow('unauthenticated')
    const legacy = await start()
    await pool.query('UPDATE oidc_flows SET auth_started_at=NULL')
    expect(await legacy.callback()).toContain('oidc_error=expired')
  })

  test('OIDC database flow boundaries survive repeated migration and equal reset time rejects', async () => {
    const { start } = await oidcFixture()
    await start()
    const before = (await pool.query('SELECT auth_started_at FROM oidc_flows')).rows[0].auth_started_at
    for (let i = 0; i < 2; i++) {
      await pool.query(CREATE_AUTH_TABLES)
      for (const sql of ALTER_OIDC_FLOWS_COLUMNS) await pool.query(sql)
    }
    expect((await pool.query('SELECT auth_started_at FROM oidc_flows')).rows[0].auth_started_at).toEqual(
      before,
    )
    await db.completeAuthRecovery(await resetLink())
    const boundary = (await pool.query(`SELECT reset_at FROM account_auth_state WHERE username='${alice}'`))
      .rows[0].reset_at
    expect(await db.getAuthGenerationAt(alice, boundary)).toBeNull()
  })
})
