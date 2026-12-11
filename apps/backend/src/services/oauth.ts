/**
 * Implements authorization code flow with PKCE (S256) for Claude.ai
 * custom connectors and other OAuth 2.1 clients.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto'

import type { Queryable } from '../db/pool.ts'
import type { CentralDb, OAuthScope } from './central-db.ts'

import { lockAuthAccount } from './central-auth-sessions.ts'

export interface OAuthDeps {
  centralDb: CentralDb
}

export interface RegisterClientInput {
  client_name: string
  redirect_uris: string[]
}

export interface RegisterClientResult {
  client_id: string
  client_name: string
  redirect_uris: string[]
  token_endpoint_auth_method: string
}

export interface CreateAuthCodeParams {
  generation: number
  scope?: OAuthScope
  client_id: string
  username: string
  redirect_uri: string
  code_challenge: string
  code_challenge_method: string
}

export interface ExchangeCodeParams {
  code: string
  client_id: string
  redirect_uri: string
  code_verifier: string
}

export interface TokenResult {
  access_token: string
  token_type: 'bearer'
  scope: OAuthScope
  expires_in: number
  refresh_token: string
}

export interface RefreshTokenParams {
  refresh_token: string
  client_id: string
}

const ACCESS_TOKEN_LIFETIME_SECONDS = 3600 // 1 hour
const AUTH_CODE_LIFETIME_SECONDS = 600 // 10 minutes

const ACCESS_TOKEN_PREFIX = 'aur_at_'
const REFRESH_TOKEN_PREFIX = 'aur_rt_'

const generateToken = (prefix: string): string => prefix + randomBytes(32).toString('base64url')

const generateClientId = (): string => 'aur_' + randomBytes(16).toString('base64url')

const generateAuthCode = (): string => randomBytes(32).toString('base64url')

const verifyPkceS256 = (codeVerifier: string, codeChallenge: string): boolean => {
  const computed = createHash('sha256').update(codeVerifier).digest('base64url')
  return computed === codeChallenge
}

export const registerClient = async (
  deps: OAuthDeps,
  input: RegisterClientInput,
): Promise<RegisterClientResult> => {
  const clientId = generateClientId()
  // Public clients only: no client secret is ever issued, so echoing a
  // requested secret-based method would leave the client unable to use /token.
  const authMethod = 'none'

  await deps.centralDb.createOAuthClient({
    client_id: clientId,
    client_name: input.client_name,
    redirect_uris: input.redirect_uris,
    token_endpoint_auth_method: authMethod,
  })

  return {
    client_id: clientId,
    client_name: input.client_name,
    redirect_uris: input.redirect_uris,
    token_endpoint_auth_method: authMethod,
  }
}

export const createAuthorizationCode = async (
  deps: OAuthDeps,
  params: CreateAuthCodeParams,
): Promise<string> => {
  const client = await deps.centralDb.getOAuthClient(params.client_id)
  if (!client) {
    throw new Error('Unknown client_id')
  }

  if (!client.redirect_uris.includes(params.redirect_uri)) {
    throw new Error('Invalid redirect_uri')
  }

  if (params.code_challenge_method !== 'S256') {
    throw new Error('Only S256 code_challenge_method is supported')
  }

  const code = generateAuthCode()
  const expiresAt = new Date(Date.now() + AUTH_CODE_LIFETIME_SECONDS * 1000)

  await deps.centralDb.authTransaction(async (tx) => {
    if ((await lockAuthAccount(tx, params.username)) !== params.generation) {
      throw new Error('Authentication expired')
    }
    await requirePasswordReady(tx, params.username)
    const grant = randomUUID()
    await tx.query(
      `INSERT INTO oauth_grants(id,username,client_id,generation,consent_version,scope) VALUES($1,$2,$3,$4,1,$5)`,
      [grant, params.username, params.client_id, params.generation, params.scope ?? 'read'],
    )
    await tx.query(
      `INSERT INTO oauth_authorization_codes(code,client_id,username,redirect_uri,code_challenge,code_challenge_method,expires_at,grant_id,scope)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        code,
        params.client_id,
        params.username,
        params.redirect_uri,
        params.code_challenge,
        params.code_challenge_method,
        expiresAt,
        grant,
        params.scope ?? 'read',
      ],
    )
  })

  return code
}

const requirePasswordReady = async (tx: Queryable, username: string) => {
  const result = await tx.query<{ password_reset_id: string | null }>(
    'SELECT password_reset_id FROM user_accounts WHERE username=$1',
    [username],
  )
  if (result.rows[0]?.password_reset_id) {
    throw new Error('Change your password in the web app before authorizing access.')
  }
}

const lockGrant = async (tx: Queryable, username: string, grantId: string | null, clientId: string) => {
  if (!grantId) throw new Error('Reconnect this client to authorize access')
  const generation = await lockAuthAccount(tx, username)
  await requirePasswordReady(tx, username)
  const grant = await tx.query<{ scope: OAuthScope }>(
    `SELECT scope FROM oauth_grants WHERE id=$1 AND username=$2 AND client_id=$3
    AND generation=$4 AND consent_version=1 AND revoked_at IS NULL AND scope IN ('read','read write') FOR UPDATE`,
    [grantId, username, clientId, generation],
  )
  if (!grant.rows.length) throw new Error('Authorization revoked; reconnect this client')
  return grant.rows[0].scope
}

const savePair = async (
  tx: Queryable,
  username: string,
  clientId: string,
  grantId: string,
  scope: OAuthScope,
): Promise<TokenResult> => {
  const access = generateToken(ACCESS_TOKEN_PREFIX)
  const refresh = generateToken(REFRESH_TOKEN_PREFIX)
  await tx.query(
    `INSERT INTO oauth_tokens(token,token_type,client_id,username,expires_at,revoked,parent_token,grant_id,scope)
    VALUES($1,'access',$2,$3,NOW()+INTERVAL '1 hour',FALSE,NULL,$4,$5)`,
    [access, clientId, username, grantId, scope],
  )
  await tx.query(
    `INSERT INTO oauth_tokens(token,token_type,client_id,username,expires_at,revoked,parent_token,grant_id,scope)
    VALUES($1,'refresh',$2,$3,NOW()+INTERVAL '30 days',FALSE,$4,$5,$6)`,
    [refresh, clientId, username, access, grantId, scope],
  )
  return {
    scope,
    access_token: access,
    refresh_token: refresh,
    token_type: 'bearer',
    expires_in: ACCESS_TOKEN_LIFETIME_SECONDS,
  }
}

export const exchangeAuthorizationCode = async (
  deps: OAuthDeps,
  params: ExchangeCodeParams,
): Promise<TokenResult> =>
  deps.centralDb.authTransaction(async (tx) => {
    const lookup = await tx.query('SELECT username,grant_id FROM oauth_authorization_codes WHERE code=$1', [
      params.code,
    ])
    const owner = lookup.rows[0]
    if (!owner) throw new Error('Invalid or expired authorization code')
    const scope = await lockGrant(tx, owner.username, owner.grant_id, params.client_id)
    const result = await tx.query(
      `SELECT * FROM oauth_authorization_codes WHERE code=$1 AND used=FALSE AND expires_at>NOW() FOR UPDATE`,
      [params.code],
    )
    const code = result.rows[0]
    if (
      !code ||
      code.scope !== scope ||
      code.client_id !== params.client_id ||
      code.redirect_uri !== params.redirect_uri ||
      !verifyPkceS256(params.code_verifier, code.code_challenge)
    ) {
      throw new Error('Invalid authorization code or verifier')
    }
    await tx.query('UPDATE oauth_authorization_codes SET used=TRUE WHERE code=$1', [params.code])
    return savePair(tx, owner.username, params.client_id, owner.grant_id, scope)
  })

export const refreshAccessToken = async (deps: OAuthDeps, params: RefreshTokenParams): Promise<TokenResult> =>
  deps.centralDb.authTransaction(async (tx) => {
    const lookup = await tx.query('SELECT username,grant_id FROM oauth_tokens WHERE token=$1', [
      params.refresh_token,
    ])
    const owner = lookup.rows[0]
    if (!owner) throw new Error('Invalid or expired refresh token')
    const scope = await lockGrant(tx, owner.username, owner.grant_id, params.client_id)
    const consumed = await tx.query(
      `UPDATE oauth_tokens SET revoked=TRUE WHERE token=$1 AND token_type='refresh'
      AND client_id=$2 AND grant_id=$3 AND scope=$4 AND revoked=FALSE AND expires_at>NOW() RETURNING parent_token`,
      [params.refresh_token, params.client_id, owner.grant_id, scope],
    )
    if (!consumed.rows[0]) throw new Error('Invalid or expired refresh token')
    await tx.query('UPDATE oauth_tokens SET revoked=TRUE WHERE token=$1 AND grant_id=$2', [
      consumed.rows[0].parent_token,
      owner.grant_id,
    ])
    return savePair(tx, owner.username, params.client_id, owner.grant_id, scope)
  })

export const validateAccessIdentity = async (
  deps: OAuthDeps,
  token: string,
): Promise<{ username: string; scope: OAuthScope } | null> =>
  deps.centralDb.authTransaction(async (tx) => {
    const result = await tx.query<{ username: string; scope: OAuthScope }>(
      `SELECT t.username,g.scope FROM oauth_tokens t
      JOIN oauth_grants g ON g.id=t.grant_id AND g.username=t.username AND g.client_id=t.client_id
      JOIN account_auth_state a ON a.username=t.username
      WHERE t.token=$1 AND t.token_type='access' AND t.revoked=FALSE AND t.expires_at>NOW()
      AND g.revoked_at IS NULL AND g.consent_version=1 AND g.generation=a.generation
      AND g.scope IN ('read','read write') AND t.scope=g.scope
      AND NOT EXISTS(SELECT 1 FROM deleted_usernames d WHERE d.username=t.username)
      AND NOT EXISTS(SELECT 1 FROM user_accounts u WHERE u.username=t.username AND u.password_reset_id IS NOT NULL)`,
      [token],
    )
    return result.rows[0] ?? null
  })

export const isOAuthAccessToken = (token: string): boolean => token.startsWith(ACCESS_TOKEN_PREFIX)

export const validateAccessToken = async (deps: OAuthDeps, token: string): Promise<string | null> =>
  (await validateAccessIdentity(deps, token))?.username ?? null

const revokeOwnedConnection = async (tx: Queryable, username: string, clientId: string) => {
  await lockAuthAccount(tx, username)
  await tx.query(
    'UPDATE oauth_grants SET revoked_at=COALESCE(revoked_at,NOW()) WHERE username=$1 AND client_id=$2',
    [username, clientId],
  )
  await tx.query('UPDATE oauth_tokens SET revoked=TRUE WHERE username=$1 AND client_id=$2', [
    username,
    clientId,
  ])
  await tx.query('UPDATE oauth_authorization_codes SET used=TRUE WHERE username=$1 AND client_id=$2', [
    username,
    clientId,
  ])
}
export const revokeConnection = (deps: OAuthDeps, username: string, clientId: string) =>
  deps.centralDb.authTransaction((tx) => revokeOwnedConnection(tx, username, clientId))

export const revokeConnectionByToken = (deps: OAuthDeps, token: string, clientId: string) =>
  deps.centralDb.authTransaction(async (tx) => {
    const lookup = await tx.query<{ username: string }>(
      'SELECT username FROM oauth_tokens WHERE token=$1 AND client_id=$2',
      [token, clientId],
    )
    const owner = lookup.rows[0]?.username
    if (!owner) return
    let generation: number
    try {
      generation = await lockAuthAccount(tx, owner)
    } catch (error) {
      if (error instanceof Error && error.message === 'unauthenticated') return
      throw error
    }
    const result = await tx.query<{ id: string }>(
      `SELECT g.id FROM oauth_tokens t JOIN oauth_grants g ON g.id=t.grant_id AND g.username=t.username AND g.client_id=t.client_id
       WHERE t.token=$1 AND t.client_id=$2 AND t.username=$3 AND t.revoked=FALSE AND t.expires_at>NOW()
       AND g.revoked_at IS NULL AND g.generation=$4 AND g.consent_version=1
       AND g.scope IN ('read','read write') AND t.scope=g.scope
       AND NOT EXISTS(SELECT 1 FROM user_accounts u WHERE u.username=t.username AND u.password_reset_id IS NOT NULL)
       FOR UPDATE OF g`,
      [token, clientId, owner, generation],
    )
    const grant = result.rows[0]?.id
    if (!grant) return
    await tx.query('UPDATE oauth_grants SET revoked_at=NOW() WHERE id=$1 AND username=$2 AND client_id=$3', [
      grant,
      owner,
      clientId,
    ])
    await tx.query(
      'UPDATE oauth_tokens SET revoked=TRUE WHERE grant_id=$1 AND username=$2 AND client_id=$3',
      [grant, owner, clientId],
    )
    await tx.query(
      'UPDATE oauth_authorization_codes SET used=TRUE WHERE grant_id=$1 AND username=$2 AND client_id=$3',
      [grant, owner, clientId],
    )
  })
