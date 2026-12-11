import express from 'express'
import { randomBytes } from 'node:crypto'
import { Client } from 'pg'
import format from 'pg-format'
import supertest from 'supertest'
import { afterAll, beforeAll, beforeEach, expect, inject, test } from 'vitest'

import { createAuthMiddleware } from '../api/middleware.ts'
import { createAuth, createPersistentAuth, authenticateSession, issueSession } from '../auth.ts'
import { createUserRole, isInvalidPasswordError, setUserPassword, userDbName } from '../db/connection.ts'
import { createRolePool, type UserDb, withTransaction } from '../db/pool.ts'
import { httpError } from '../http-error.ts'
import { createOAuthRouter } from '../routes/oauth-router.ts'
import { createTableStatements } from '../schema.ts'
import { createTestDatabase, type TestDatabase } from '../test/db-test-helper.ts'
import { type AccountPasswords, createAccountPasswords } from './account-passwords.ts'
import { createAccountRecovery, hashEmailLinkToken } from './account-recovery.ts'
import { createCentralDb } from './central-db.ts'
import { CREATE_DELETED_USERNAMES_TABLE } from './central-deleted-usernames.ts'
import { ALTER_USER_ACCOUNTS_LOGIN_COLUMNS, CREATE_USER_ACCOUNTS_TABLE } from './central-user-accounts.ts'

const suffix = randomBytes(4).toString('hex')
const username = `pwuser_${suffix}`
const actor = `pwadm_${suffix}`
const oldPassword = 'synthetic previous password'
const newPassword = ' new synthetic lösenord ✓ '
let admin: Client
let personal: Client
let pool: UserDb
let database: TestDatabase
let passwords: AccountPasswords

const uriFor = (databaseName: string, user?: string, password?: string) => {
  const uri = new URL(inject('pgAdminUri') ?? '')
  uri.pathname = `/${databaseName}`
  if (user !== undefined) uri.username = user
  if (password !== undefined) uri.password = password
  return uri.toString()
}

const verify = async (user: string, password: string) => {
  const client = new Client({ connectionString: uriFor(userDbName(user), user, password) })
  try {
    await client.connect()
    await client.query('SELECT 1')
  } finally {
    await client.end().catch(() => {})
  }
}

const stored = async () =>
  (await admin.query('SELECT rolpassword FROM pg_authid WHERE rolname = $1', [username])).rows[0].rolpassword

beforeAll(async () => {
  database = await createTestDatabase()
  pool = createRolePool({ connectionString: database.uri, max: 4 })
  admin = new Client({ connectionString: uriFor('postgres') })
  await admin.connect()
  await createUserRole(admin, username, oldPassword)
  await admin.query(format('CREATE DATABASE %I OWNER %I', userDbName(username), username))
  personal = new Client({ connectionString: uriFor(userDbName(username)) })
  await personal.connect()
  await personal.query(createTableStatements.webauthn_credentials)
  await personal.query(
    "INSERT INTO webauthn_credentials (credential_id, public_key) VALUES ('synthetic-key', decode('1234', 'hex'))",
  )
  await personal.query('CREATE TABLE private_proof (value TEXT)')
  await personal.query("INSERT INTO private_proof VALUES ('synthetic private record')")
  for (const statement of [
    CREATE_USER_ACCOUNTS_TABLE,
    ...ALTER_USER_ACCOUNTS_LOGIN_COLUMNS,
    CREATE_DELETED_USERNAMES_TABLE,
    'CREATE TABLE admins (username TEXT PRIMARY KEY)',
  ]) {
    await pool.query(statement)
  }
  await createCentralDb({
    getClient: async () => pool,
    withTransaction: (fn) => withTransaction(pool, fn),
  }).initializeCentralDb()
  passwords = createAccountPasswords((fn) => withTransaction(pool, fn), verify)
}, 120000)

beforeEach(async () => {
  await pool.query('TRUNCATE auth_sessions, account_auth_state, user_accounts, admins, deleted_usernames')
  await pool.query('INSERT INTO admins VALUES ($1)', [actor])
  await pool.query('INSERT INTO user_accounts (username, password_login) VALUES ($1, FALSE)', [username])
  await setUserPassword(admin, username, oldPassword)
})

afterAll(async () => {
  await personal?.end()
  await pool?.end()
  if (admin) {
    await admin.query(format('DROP DATABASE IF EXISTS %I', userDbName(username)))
    await admin.query(format('DROP ROLE IF EXISTS %I', username))
    await admin.end()
  }
  await database?.drop()
})

test('admin resets a passkey-only account: new password works, old fails, data and passkey stay identical', async () => {
  const before = (await personal.query('SELECT * FROM webauthn_credentials')).rows
  expect(await passwords.resetAccountPassword(actor, username, newPassword)).toEqual({ ok: true })
  await expect(verify(username, newPassword)).resolves.toBeUndefined()
  await expect(verify(username, oldPassword)).rejects.toSatisfy(isInvalidPasswordError)
  expect(await stored()).toMatch(/^SCRAM-SHA-256\$/)
  expect(
    (await pool.query('SELECT password_login FROM user_accounts WHERE username = $1', [username])).rows[0]
      .password_login,
  ).toBe(true)
  expect((await personal.query('SELECT * FROM webauthn_credentials')).rows).toEqual(before)
  expect((await personal.query('SELECT * FROM private_proof')).rows).toEqual([
    { value: 'synthetic private record' },
  ])
})

test('self-change proves current password before writing and enables password metadata', async () => {
  const before = await stored()
  expect(await passwords.changeAccountPassword(username, 'wrong', newPassword)).toMatchObject({
    ok: false,
    status: 401,
  })
  expect(await stored()).toBe(before)
  expect(await passwords.changeAccountPassword(username, oldPassword, newPassword)).toEqual({
    ok: true,
    sign_in_required: false,
  })
  await expect(verify(username, newPassword)).resolves.toBeUndefined()
})

test('database outages during current-password proof roll back without changing credentials', async () => {
  const failing = createAccountPasswords(
    (fn) => withTransaction(pool, fn),
    async () => {
      throw new Error('synthetic outage')
    },
  )
  const before = await stored()
  await expect(failing.changeAccountPassword(username, oldPassword, newPassword)).rejects.toThrow(
    'synthetic outage',
  )
  expect(await stored()).toBe(before)
})

test('revoked, ordinary and deleted administrator actors cannot use the service directly', async () => {
  const before = await stored()
  expect(await passwords.resetAccountPassword(username, username, newPassword)).toMatchObject({ status: 403 })
  await pool.query('DELETE FROM admins')
  expect(await passwords.resetAccountPassword(actor, username, newPassword)).toMatchObject({ status: 403 })
  await pool.query('INSERT INTO admins VALUES ($1)', [actor])
  await pool.query('INSERT INTO deleted_usernames (username, deleted_by) VALUES ($1, $1)', [actor])
  expect(await passwords.resetAccountPassword(actor, username, newPassword)).toMatchObject({ status: 403 })
  expect(await stored()).toBe(before)
})

test('rejects reserved, missing, deleted, privileged and incomplete account targets', async () => {
  const before = await stored()
  for (const target of ['postgres', 'root', 'aurboda', 'missing_user', "bad';--"]) {
    expect(await passwords.resetAccountPassword(actor, target, newPassword)).toMatchObject({
      ok: false,
      status: 404,
    })
  }
  await pool.query('INSERT INTO deleted_usernames (username, deleted_by) VALUES ($1, $2)', [username, actor])
  expect(await passwords.resetAccountPassword(actor, username, newPassword)).toMatchObject({ status: 404 })
  await pool.query('DELETE FROM deleted_usernames')
  await admin.query(format('ALTER ROLE %I CREATEROLE', username))
  try {
    expect(await passwords.resetAccountPassword(actor, username, newPassword)).toMatchObject({ status: 404 })
  } finally {
    await admin.query(format('ALTER ROLE %I NOCREATEROLE', username))
  }
  await pool.query('DELETE FROM user_accounts')
  expect(await passwords.resetAccountPassword(actor, username, newPassword)).toMatchObject({ status: 409 })
  expect(await stored()).toBe(before)
})

test('invalid new or empty current passwords cannot trigger a credential write', async () => {
  const before = await stored()
  for (const value of ['', 'x'.repeat(1025), 'bad\0password']) {
    expect(await passwords.resetAccountPassword(actor, username, value)).toMatchObject({ status: 400 })
  }
  expect(await passwords.changeAccountPassword(username, '', newPassword)).toMatchObject({ status: 400 })
  expect(await stored()).toBe(before)
})

test('metadata-write failure rolls back the actual Postgres role password', async () => {
  const before = await stored()
  await pool.query(
    "CREATE FUNCTION refuse_password_metadata() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic metadata failure'; END $$",
  )
  await pool.query(
    'CREATE TRIGGER refuse_password_metadata BEFORE UPDATE ON user_accounts FOR EACH ROW EXECUTE FUNCTION refuse_password_metadata()',
  )
  try {
    await expect(passwords.resetAccountPassword(actor, username, newPassword)).rejects.toThrow(
      'synthetic metadata failure',
    )
  } finally {
    await pool.query('DROP TRIGGER refuse_password_metadata ON user_accounts')
    await pool.query('DROP FUNCTION refuse_password_metadata()')
  }
  expect(await stored()).toBe(before)
  await expect(verify(username, oldPassword)).resolves.toBeUndefined()
})

test('concurrent changes cannot both authenticate with the old password', async () => {
  const outcomes = await Promise.all([
    passwords.changeAccountPassword(username, oldPassword, 'synthetic first new password'),
    passwords.changeAccountPassword(username, oldPassword, 'synthetic second new password'),
  ])
  expect(outcomes.filter((result) => result.ok)).toHaveLength(1)
  expect(outcomes.filter((result) => !result.ok && result.status === 401)).toHaveLength(1)
})

const resetId = async (): Promise<string | null> =>
  (await pool.query('SELECT password_reset_id FROM user_accounts WHERE username = $1', [username])).rows[0]
    .password_reset_id

test('admin reset requires a new effective password and completes atomically with a fresh sign-in requirement', async () => {
  await passwords.resetAccountPassword(actor, username, 'starter\u00adpassword')
  const id = await resetId()
  expect(id).toBeTruthy()
  expect(
    await passwords.changeAccountPassword(
      username,
      'starterpassword',
      'starter\u00adpassword',
      id ?? undefined,
    ),
  ).toMatchObject({ ok: false, status: 400 })
  expect(await resetId()).toBe(id)
  expect(
    await passwords.changeAccountPassword(username, 'starterpassword', newPassword, id ?? undefined),
  ).toEqual({ ok: true, sign_in_required: true })
  expect(await resetId()).toBeNull()
  await expect(verify(username, newPassword)).resolves.toBeUndefined()
})

test('a repeated admin reset makes the previous reset session unable to change the account', async () => {
  await passwords.resetAccountPassword(actor, username, 'first starter')
  const first = await resetId()
  await passwords.resetAccountPassword(actor, username, 'second starter')
  const second = await resetId()
  expect(second).not.toBe(first)
  const before = await stored()
  expect(
    await passwords.changeAccountPassword(username, 'second starter', newPassword, first ?? undefined),
  ).toMatchObject({ ok: false, status: 401 })
  expect(await stored()).toBe(before)
  expect(await resetId()).toBe(second)
})

test('password proof and issuance hold the same lock as forced completion', async () => {
  await passwords.resetAccountPassword(actor, username, 'starter')
  let unlock: (() => void) | undefined
  let entered: (() => void) | undefined
  const started = new Promise<void>((resolve) => {
    entered = resolve
  })
  const wait = new Promise<void>((resolve) => {
    unlock = resolve
  })
  const issuance = passwords.withPasswordLogin(username, async (id) => {
    await verify(username, 'starter')
    entered?.()
    await wait
    return id
  })
  await started
  let completed = false
  const completion = passwords.changeAccountPassword(username, 'starter', newPassword).then((result) => {
    completed = true
    return result
  })
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(completed).toBe(false)
  const expected = await resetId()
  unlock?.()
  expect(await issuance).toBe(expected)
  expect(await completion).toMatchObject({ ok: true, sign_in_required: true })
  expect(await resetId()).toBeNull()
})

test('email recovery password updates use the same lock and preserve mandatory reset state', async () => {
  await passwords.resetAccountPassword(actor, username, 'starter')
  const id = await resetId()
  await passwords.setRecoveryPassword(username, 'recovered password')
  expect(await resetId()).toBe(id)
  await expect(verify(username, 'recovered password')).resolves.toBeUndefined()
  await expect(verify(username, 'starter')).rejects.toSatisfy(isInvalidPasswordError)
})

test('OAuth proof and code issuance succeed with one central connection, including a queued admin reset', async () => {
  const one = createRolePool({ connectionString: database.uri, max: 1, connectionTimeoutMillis: 1000 })
  try {
    const central = createCentralDb({
      getClient: async () => one,
      withTransaction: (run) => withTransaction(one, run),
    })
    await central.initializeCentralDb()
    await central.createOAuthClient({
      client_id: 'synthetic-client',
      client_name: 'Synthetic test',
      redirect_uris: ['https://client.example.test/cb'],
      token_endpoint_auth_method: 'none',
    })
    let entered: (() => void) | undefined
    let release: (() => void) | undefined
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    const resume = new Promise<void>((resolve) => {
      release = resolve
    })
    const app = express().use(
      createOAuthRouter({
        centralDb: central,
        failedLogins: {
          begin: () => ({ allowed: true, succeeded: () => {}, inconclusive: () => {} }),
          clear: () => {},
        },
        loginToUserDb: async (user, password) => {
          await verify(user, password)
          entered?.()
          await resume
        },
        webHost: 'https://app.example.test',
      }),
    )
    const signingIn = supertest(app)
      .post('/authorize')
      .type('form')
      .send({
        consent: 'authorize',
        client_id: 'synthetic-client',
        redirect_uri: 'https://client.example.test/cb',
        code_challenge: 'synthetic-challenge',
        code_challenge_method: 'S256',
        username,
        password: oldPassword,
      })
      .then((response) => response)
    await started
    const resetting = central.resetAccountPassword(actor, username, 'next starter password')
    release?.()
    const response = await signingIn
    expect(response.status).toBe(302)
    expect(new URL(response.headers.location).searchParams.get('code')).toBeTruthy()
    expect(await resetting).toEqual({ ok: true })
    expect(await central.getPasswordResetId(username)).toBeTruthy()
  } finally {
    await one.end()
  }
})

test('email recovery consumes its link and changes credentials atomically with one central connection', async () => {
  const one = createRolePool({ connectionString: database.uri, max: 1, connectionTimeoutMillis: 1000 })
  try {
    const central = createCentralDb({
      getClient: async () => one,
      withTransaction: (run) => withTransaction(one, run),
    })
    await central.initializeCentralDb()
    const email = 'synthetic@example.test'
    await central.setUserEmail(username, email)
    await central.markEmailVerified(username, email)
    await passwords.resetAccountPassword(actor, username, 'starter')
    const id = await resetId()
    const token = 'synthetic-recovery-token'
    await central.issueAccountEmailToken({
      username,
      email,
      purpose: 'reset',
      token_hash: hashEmailLinkToken(token),
      expires_at: new Date(Date.now() + 60000),
    })
    const recovery = createAccountRecovery({
      centralDb: central,
      webHost: 'https://app.example.test',
      isValidUsername: () => true,
      setPassword: central.setRecoveryPassword,
      createSessionToken: () => 'synthetic-recovery-session',
      clearFailedLogins: () => {},
      mailer: { isConfigured: async () => false, send: async () => ({ ok: true }) },
      verificationLimiter: { take: () => ({ allowed: true }) },
      recoveryLimiter: { take: () => ({ allowed: true }) },
      audit: async () => {},
      pruneAuditLog: async () => {},
    })
    expect(await recovery.completeRecovery(token, 'email recovered password')).toMatchObject({
      ok: true,
      username,
    })
    expect(await resetId()).toBe(id)
    await expect(verify(username, 'email recovered password')).resolves.toBeUndefined()
    expect(await recovery.completeRecovery(token, 'another password')).toEqual({ ok: false })
  } finally {
    await one.end()
  }
})

test('persistent login and reset-only credentials share the password transaction without promoting resets', async () => {
  const central = createCentralDb({
    getClient: async () => pool,
    withTransaction: (fn) => withTransaction(pool, fn),
  })
  const codec = createAuth('0123456789abcdef0123456789abcdef')
  const auth = createPersistentAuth(central, codec)
  const login = (password: string) =>
    passwords.withPasswordLogin(username, async (pendingResetId, tx) => {
      await verify(username, password)
      return pendingResetId
        ? auth.createPasswordResetToken(username, pendingResetId)
        : issueSession(auth, username, await central.getAuthGeneration(username), undefined, tx)
    })
  const trusted = await login(oldPassword)
  expect(await authenticateSession(auth, trusted)).toEqual({ purpose: 'session', username })
  expect(await authenticateSession(auth, codec.createToken(username))).toBeNull()
  await passwords.resetAccountPassword(actor, username, newPassword)
  const restricted = await login(newPassword)
  const firstId = (await authenticateSession(auth, restricted))!
  expect(firstId.purpose).toBe('password_change')
  const middleware = createAuthMiddleware(auth, httpError(401, 'Unauthorized'), central.getPasswordResetId)
  const app = express()
  app.get('/account/password', middleware, (_req, res) => res.json({ success: true }))
  app.get('/private', middleware, (_req, res) => res.json({ success: true }))
  app.use(((error, _req, res, _next) =>
    res.status(error.status ?? 500).json({ success: false })) as express.ErrorRequestHandler)
  await supertest(app).get('/private').set('Authorization', `Bearer ${restricted}`).expect(403)
  await supertest(app).get('/private').set('Authorization', `Bearer ${trusted}`).expect(403)
  await supertest(app).get('/account/password').set('Authorization', `Bearer ${restricted}`).expect(200)
  await passwords.resetAccountPassword(actor, username, oldPassword)
  await supertest(app).get('/account/password').set('Authorization', `Bearer ${restricted}`).expect(401)
  const replacement = await login(oldPassword)
  const replacementId = (await authenticateSession(auth, replacement))!
  if (replacementId.purpose !== 'password_change') throw new Error('Expected restricted identity')
  expect(
    await passwords.changeAccountPassword(username, oldPassword, newPassword, replacementId.reset_id),
  ).toMatchObject({ ok: true })
  await supertest(app).get('/account/password').set('Authorization', `Bearer ${replacement}`).expect(401)
  await supertest(app).get('/account/password').set('Authorization', `Bearer ${trusted}`).expect(200)
})
