import { createHash, randomBytes } from 'node:crypto'
import format from 'pg-format'

import type { Queryable } from '../db/pool.ts'
import type { CentralDbDeps } from './central-db.ts'

import { scramSha256Verifier } from '../db/scram.ts'
import { isValidUsername } from './account-username.ts'

export const CREATE_AUTH_TABLES = `
CREATE TABLE IF NOT EXISTS account_auth_state (
  username VARCHAR(255) PRIMARY KEY, generation INTEGER NOT NULL DEFAULT 0
);
ALTER TABLE account_auth_state ADD COLUMN IF NOT EXISTS reset_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY, username VARCHAR(255) NOT NULL,
  generation INTEGER NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS auth_sessions_user ON auth_sessions(username);
CREATE TABLE IF NOT EXISTS oauth_grants (
  id UUID PRIMARY KEY, username VARCHAR(255) NOT NULL, client_id VARCHAR(255) NOT NULL REFERENCES oauth_clients(client_id),
  generation INTEGER NOT NULL, consent_version INTEGER NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), revoked_at TIMESTAMPTZ
);
ALTER TABLE oauth_grants ADD COLUMN IF NOT EXISTS scope TEXT;
CREATE INDEX IF NOT EXISTS oauth_grants_user ON oauth_grants(username);
ALTER TABLE oauth_tokens ADD COLUMN IF NOT EXISTS grant_id UUID REFERENCES oauth_grants(id);
ALTER TABLE oauth_authorization_codes ADD COLUMN IF NOT EXISTS grant_id UUID REFERENCES oauth_grants(id);
ALTER TABLE oidc_codes ADD COLUMN IF NOT EXISTS auth_generation INTEGER;
`

export const hashSessionToken = (token: string) => createHash('sha256').update(token).digest('hex')
export const newSessionToken = () => `aur_st_${randomBytes(32).toString('base64url')}`

export const lockAuthAccount = async (tx: Queryable, username: string): Promise<number> => {
  await tx.query('INSERT INTO account_auth_state(username) VALUES ($1) ON CONFLICT DO NOTHING', [username])
  const state = await tx.query<{ generation: number }>(
    'SELECT generation FROM account_auth_state WHERE username=$1 FOR UPDATE',
    [username],
  )
  const deleted = await tx.query('SELECT 1 FROM deleted_usernames WHERE username=$1', [username])
  if (deleted.rows.length) throw new Error('unauthenticated')
  return state.rows[0].generation
}

const insertSession = async (tx: Queryable, username: string, generation: number) => {
  const token = newSessionToken()
  await tx.query('INSERT INTO auth_sessions(token_hash,username,generation) VALUES ($1,$2,$3)', [
    hashSessionToken(token),
    username,
    generation,
  ])
  return token
}

export interface ConnectedGrant {
  id: string
  client_id: string
  client_name: string
  created_at: Date
  revoked_at: Date | null
}

export interface AuthSessionsApi {
  authTransaction: CentralDbDeps['withTransaction']
  getAuthGeneration: (username: string) => Promise<number>
  getAuthGenerationAt: (username: string, startedAt: Date) => Promise<number | null>
  issueSession: (
    username: string,
    generation: number,
    parentToken?: string,
    tx?: Queryable,
  ) => Promise<string>
  resolveSession: (token: string) => Promise<string | null>
  revokeSession: (token: string) => Promise<void>
  completeAuthRecovery: (
    tokenHash: string,
    password?: string,
  ) => Promise<{ username: string; email: string; token: string; is_admin: boolean } | null>
  listConnectedGrants: (username: string) => Promise<ConnectedGrant[]>
  revokeConnectedGrant: (username: string, id: string) => Promise<boolean>
}

export const createAuthSessionsApi = ({ getClient, withTransaction }: CentralDbDeps): AuthSessionsApi => ({
  authTransaction: withTransaction,
  getAuthGeneration: async (username) => {
    // Credential checks only take a snapshot. Initialize state under the account
    // lock at successful issuance, so failed logins cannot persist arbitrary names.
    const result = await (
      await getClient()
    ).query<{ generation: number; deleted: boolean }>(
      `SELECT COALESCE((SELECT generation FROM account_auth_state WHERE username=$1),0) AS generation,
       EXISTS(SELECT 1 FROM deleted_usernames WHERE username=$1) AS deleted`,
      [username],
    )
    if (result.rows[0].deleted) throw new Error('unauthenticated')
    return result.rows[0].generation
  },
  getAuthGenerationAt: (username, startedAt) =>
    withTransaction(async (tx) => {
      const generation = await lockAuthAccount(tx, username)
      const valid = await tx.query(
        'SELECT 1 FROM account_auth_state WHERE username=$1 AND (reset_at IS NULL OR reset_at < $2)',
        [username, startedAt],
      )
      return valid.rows.length ? generation : null
    }),
  issueSession: (username, generation, parentToken, currentTx) => {
    const write = async (tx: Queryable) => {
      if ((await lockAuthAccount(tx, username)) !== generation) throw new Error('unauthenticated')
      if (parentToken !== undefined) {
        const parent = await tx.query(
          'SELECT 1 FROM auth_sessions WHERE token_hash=$1 AND username=$2 AND generation=$3 AND revoked_at IS NULL FOR UPDATE',
          [hashSessionToken(parentToken), username, generation],
        )
        if (!parent.rows.length) throw new Error('unauthenticated')
      }
      return insertSession(tx, username, generation)
    }
    return currentTx ? write(currentTx) : withTransaction(write)
  },
  resolveSession: async (token) => {
    if (!/^aur_st_[A-Za-z0-9_-]{43}$/.test(token)) return null
    const result = await (
      await getClient()
    ).query<{ username: string }>(
      `SELECT s.username FROM auth_sessions s JOIN account_auth_state a USING(username)
       WHERE s.token_hash=$1 AND s.generation=a.generation AND s.revoked_at IS NULL
       AND NOT EXISTS(SELECT 1 FROM deleted_usernames d WHERE d.username=s.username)`,
      [hashSessionToken(token)],
    )
    return result.rows[0]?.username ?? null
  },
  revokeSession: (token) =>
    withTransaction(async (tx) => {
      const found = await tx.query<{ username: string }>(
        'SELECT username FROM auth_sessions WHERE token_hash=$1',
        [hashSessionToken(token)],
      )
      if (!found.rows[0]) return
      const username = found.rows[0].username
      await lockAuthAccount(tx, username)
      await tx.query('UPDATE auth_sessions SET revoked_at=COALESCE(revoked_at,NOW()) WHERE token_hash=$1', [
        hashSessionToken(token),
      ])
    }),
  completeAuthRecovery: (tokenHash, password) =>
    withTransaction(async (tx) => {
      const lookup = await tx.query<{ username: string }>(
        "SELECT username FROM account_email_tokens WHERE token_hash=$1 AND purpose='reset'",
        [tokenHash],
      )
      if (!lookup.rows[0]) return null
      const username = lookup.rows[0].username
      if (!isValidUsername(username)) return null
      const generation = await lockAuthAccount(tx, username)
      const valid = await tx.query<{ email: string }>(
        `SELECT t.email FROM account_email_tokens t JOIN user_accounts a USING(username)
       WHERE t.token_hash=$1 AND t.purpose='reset' AND t.used_at IS NULL AND t.expires_at>NOW()
       AND a.email=t.email AND a.email_verified_at IS NOT NULL
       AND (a.password_reset_id IS NULL OR $2::boolean) FOR UPDATE OF t,a`,
        [tokenHash, password !== undefined],
      )
      if (!valid.rows[0]) return null
      if (password !== undefined) {
        if (!password) throw new Error('A password must not be empty')
        await tx.query(
          format('ALTER ROLE %I WITH ENCRYPTED PASSWORD %L', username, scramSha256Verifier(password)),
        )
        await tx.query('UPDATE user_accounts SET password_login=TRUE WHERE username=$1', [username])
      }
      await tx.query(
        'UPDATE account_auth_state SET generation=generation+1,reset_at=clock_timestamp() WHERE username=$1',
        [username],
      )
      await tx.query('UPDATE auth_sessions SET revoked_at=COALESCE(revoked_at,NOW()) WHERE username=$1', [
        username,
      ])
      await tx.query('UPDATE oauth_grants SET revoked_at=COALESCE(revoked_at,NOW()) WHERE username=$1', [
        username,
      ])
      await tx.query(
        "UPDATE account_email_tokens SET used_at=COALESCE(used_at,NOW()) WHERE username=$1 AND purpose='reset'",
        [username],
      )
      await tx.query('UPDATE oauth_authorization_codes SET used=TRUE WHERE username=$1', [username])
      const admin = await tx.query('SELECT 1 FROM admins WHERE username=$1', [username])
      return {
        username,
        email: valid.rows[0].email,
        token: await insertSession(tx, username, generation + 1),
        is_admin: !!admin.rows.length,
      }
    }),
  listConnectedGrants: async (username) =>
    (
      await (
        await getClient()
      ).query<ConnectedGrant>(
        `SELECT g.id,g.client_id,c.client_name,g.created_at,g.revoked_at FROM oauth_grants g
     JOIN oauth_clients c USING(client_id) WHERE g.username=$1 ORDER BY g.created_at DESC`,
        [username],
      )
    ).rows,
  revokeConnectedGrant: (username, id) =>
    withTransaction(async (tx) => {
      await lockAuthAccount(tx, username)
      const result = await tx.query(
        'UPDATE oauth_grants SET revoked_at=COALESCE(revoked_at,NOW()) WHERE username=$1 AND id=$2',
        [username, id],
      )
      return !!result.rowCount
    }),
})
