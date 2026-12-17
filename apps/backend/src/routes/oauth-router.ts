import {
  type BaseResponse,
  type OAuthConnectionsResponse,
  type RevokeOAuthConnectionBody,
  revokeOAuthConnectionBodySchema,
} from '@aurboda/api-spec'
/**
 * Provides endpoints required by the MCP spec for OAuth 2.1 authorization
 * server discovery, authorization, token exchange, and dynamic client
 * registration. Endpoints are mounted at the domain root level.
 */
import express, { type Request, type Response } from 'express'

import type { FailedLogins } from '../api/rate-limit-middleware.ts'

import { type Auth, authenticate } from '../auth.ts'
import { isInvalidPasswordError } from '../db/index.ts'
import { type CentralDb, createCentralDb } from '../services/central-db.ts'
import {
  createAuthorizationCode,
  exchangeAuthorizationCode,
  refreshAccessToken,
  registerClient,
  revokeConnection,
  revokeConnectionByToken,
} from '../services/oauth.ts'
import { PASSWORD_CHANGE_REQUIRED } from '../services/password-change-gate.ts'
import { tooManyFailedLoginsMessage } from '../services/rate-limit.ts'
import { typedRouter } from '../typed-router.ts'
import { validateBody } from '../validation.ts'

export interface OAuthRouterDeps {
  auth?: Auth
  centralDb: CentralDb
  failedLogins: FailedLogins
  loginToUserDb: (username: string, password: string) => Promise<unknown>
  webHost: string
}

const loginFormHtml = (params: {
  client_name: string
  client_id: string
  redirect_uri: string
  state: string
  code_challenge: string
  code_challenge_method: string
  error?: string
  write_access?: boolean
}) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Aurboda — Sign In</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: system-ui, sans-serif; background: #0f172a; color: #e2e8f0; display: flex; justify-content: center; align-items: center; min-height: 100vh; }
    .card { background: #1e293b; border-radius: 12px; padding: 2rem; width: 100%; max-width: 400px; box-shadow: 0 4px 24px rgba(0,0,0,0.3); }
    h1 { font-size: 1.5rem; margin-bottom: 0.5rem; }
    p.sub { color: #94a3b8; margin-bottom: 1.5rem; font-size: 0.9rem; }
    label { display: block; margin-bottom: 0.25rem; font-size: 0.875rem; color: #94a3b8; }
    input[type="text"], input[type="password"] { width: 100%; padding: 0.6rem 0.75rem; border: 1px solid #334155; border-radius: 6px; background: #0f172a; color: #e2e8f0; font-size: 1rem; margin-bottom: 1rem; }
    input:focus { outline: none; border-color: #6366f1; }
    button { width: 100%; padding: 0.7rem; border: none; border-radius: 6px; background: #6366f1; color: white; font-size: 1rem; cursor: pointer; font-weight: 500; }
    button:hover { background: #4f46e5; }
    .error { background: #7f1d1d; color: #fca5a5; padding: 0.6rem 0.75rem; border-radius: 6px; margin-bottom: 1rem; font-size: 0.875rem; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Aurboda</h1>
    <p class="sub">Connect <strong>${escapeHtml(params.client_name)}</strong> (name supplied by the client).<br>Client ID: ${escapeHtml(params.client_id)}<br>Return address: ${escapeHtml(params.redirect_uri)}</p>
    <p>Authorize this connection to read private health and personal data, including private Journal text. Read-only access excludes mutations. If you allow changes, the client can read, create, change and delete data through the full tool set, including exports and permitted account actions. External providers handle retrieved information under their own policies; revocation cannot recall copies already retrieved.</p>
    ${params.error ? `<div class="error">${params.error}</div>` : ''}
    <form method="POST" action="/authorize">
      <input type="hidden" name="client_id" value="${escapeHtml(params.client_id)}">
      <input type="hidden" name="redirect_uri" value="${escapeHtml(params.redirect_uri)}">
      <input type="hidden" name="state" value="${escapeHtml(params.state)}">
      <input type="hidden" name="code_challenge" value="${escapeHtml(params.code_challenge)}">
      <input type="hidden" name="code_challenge_method" value="${escapeHtml(params.code_challenge_method)}">
      <p class="sub">Read-only analysis is the default. It excludes account exports, stored connection credentials and editing or deletion. Enable write access only if you want this client to change your data and use the full tool set.</p>
      <label><input type="checkbox" name="write_access" value="yes" ${params.write_access ? 'checked' : ''}> Also allow changes (read and write)</label>
      <label for="username">Username</label>
      <input type="text" id="username" name="username" required autocomplete="username">
      <label for="password">Password</label>
      <input type="password" id="password" name="password" required autocomplete="current-password">
      <label><input type="checkbox" name="consent" value="authorize" required> I authorize this access.</label>
      <button type="submit">Authorize connection</button>
    </form>
  </div>
</body>
</html>`

const escapeHtml = (str: string): string =>
  str.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

export const createOAuthRouter = (deps: OAuthRouterDeps) => {
  const { centralDb, failedLogins, loginToUserDb, webHost } = deps
  const router = typedRouter()
  const oauthDeps = { centralDb }

  const protectedResourceMetadata = (_req: Request, res: Response) => {
    res.json({
      resource: `${webHost}/mcp`,
      authorization_servers: [webHost],
      bearer_methods_supported: ['header'],
    })
  }
  router.get('/.well-known/oauth-protected-resource', protectedResourceMetadata)
  router.get('/.well-known/oauth-protected-resource/mcp', protectedResourceMetadata)

  router.get('/.well-known/oauth-authorization-server', (_req: Request, res: Response) => {
    const issuer = webHost
    res.json({
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      registration_endpoint: `${issuer}/register`,
      revocation_endpoint: `${issuer}/revoke`,
      scopes_supported: ['read', 'write'],
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
    })
  })

  router.get('/authorize', async (req: Request, res: Response) => {
    const { client_id, redirect_uri, state, code_challenge, code_challenge_method } = req.query as Record<
      string,
      string
    >

    if (!client_id || !redirect_uri || !code_challenge || !code_challenge_method) {
      res.status(400).send('Missing required OAuth parameters')
      return
    }

    const client = await centralDb.getOAuthClient(client_id)
    if (!client || !client.redirect_uris.includes(redirect_uri) || code_challenge_method !== 'S256') {
      res.status(400).send('Invalid OAuth request')
      return
    }
    res
      .set('Cache-Control', 'no-store')
      .type('html')
      .send(
        loginFormHtml({
          client_name: client.client_name,
          client_id,
          redirect_uri,
          state: state ?? '',
          code_challenge,
          code_challenge_method,
        }),
      )
  })

  // eslint-disable-next-line complexity -- validates consent and client binding before the existing throttled credential flow
  router.post('/authorize', express.urlencoded({ extended: false }), async (req: Request, res: Response) => {
    const { client_id, redirect_uri, state, code_challenge, code_challenge_method, username, password } =
      req.body ?? {}

    if (
      ![client_id, redirect_uri, code_challenge, code_challenge_method, username, password].every(
        (value) => typeof value === 'string' && value.length > 0,
      )
    ) {
      res.status(400).send('Missing required parameters')
      return
    }

    if (
      [client_id, redirect_uri, code_challenge, code_challenge_method, username, password].some(
        (value) => typeof value !== 'string',
      ) ||
      req.body.consent !== 'authorize'
    ) {
      res.status(400).send('Explicit authorization is required')
      return
    }
    const client = await centralDb.getOAuthClient(client_id)
    if (!client || !client.redirect_uris.includes(redirect_uri) || code_challenge_method !== 'S256') {
      res.status(400).send('Invalid OAuth request')
      return
    }
    const form = {
      client_name: client.client_name,
      client_id,
      redirect_uri,
      state: typeof state === 'string' ? state : '',
      code_challenge,
      code_challenge_method,
    }
    const attempt = failedLogins.begin(req, username)
    if (!attempt.allowed) {
      const wait = attempt.retry_after_seconds
      res
        .status(429)
        .set('Retry-After', String(wait))
        .type('html')
        .send(loginFormHtml({ ...form, error: tooManyFailedLoginsMessage(wait) }))
      return
    }

    // A database we cannot reach is not a bad password: report it as one and
    // the user goes off changing a credential that was fine.
    const generation = await centralDb.getAuthGeneration(username)
    let code: string | null
    try {
      code = await centralDb.withPasswordLogin(username, async (resetId, tx) => {
        await loginToUserDb(username, password)
        if (resetId) return null
        const scopedDb = createCentralDb({
          getClient: async () => tx,
          withTransaction: async (run) => run(tx),
        })
        return createAuthorizationCode(
          { centralDb: scopedDb },
          {
            generation,
            scope: req.body.write_access === 'yes' ? 'read write' : 'read',
            client_id,
            username,
            redirect_uri,
            code_challenge,
            code_challenge_method,
          },
        )
      })
    } catch (err) {
      const badCredentials = isInvalidPasswordError(err)
      if (!badCredentials) {
        attempt.inconclusive()
        console.error(`OAuth login for ${username} failed to reach the database:`, err)
      }
      res.type('html').send(
        loginFormHtml({
          ...form,
          error: badCredentials
            ? 'Invalid username or password'
            : 'Could not reach the database — this is a server problem, not your password. Try again shortly.',
        }),
      )
      return
    }
    attempt.succeeded()
    if (code === null) {
      res
        .status(403)
        .type('html')
        .send(loginFormHtml({ ...form, error: PASSWORD_CHANGE_REQUIRED.error }))
      return
    }

    try {
      const redirectUrl = new URL(redirect_uri)
      redirectUrl.searchParams.set('code', code)
      if (state) {
        redirectUrl.searchParams.set('state', state)
      }

      res.redirect(302, redirectUrl.toString())
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Authorization failed'
      res.status(400).json({ error: message })
    }
  })

  router.post('/token', express.urlencoded({ extended: false }), async (req: Request, res: Response) => {
    const body = req.body ?? {}
    const { grant_type } = body
    if (!grant_type) {
      res.status(400).json({ error: 'invalid_request', error_description: 'Missing grant_type' })
      return
    }

    try {
      if (grant_type === 'authorization_code') {
        const { code, client_id, redirect_uri, code_verifier } = body
        if (!code || !client_id || !redirect_uri || !code_verifier) {
          res.status(400).json({ error: 'invalid_request', error_description: 'Missing required parameters' })
          return
        }

        const result = await exchangeAuthorizationCode(oauthDeps, {
          code,
          client_id,
          redirect_uri,
          code_verifier,
        })

        res.set('Cache-Control', 'no-store').json(result)
      } else if (grant_type === 'refresh_token') {
        const { refresh_token, client_id } = body
        if (!refresh_token || !client_id) {
          res.status(400).json({ error: 'invalid_request', error_description: 'Missing required parameters' })
          return
        }

        const result = await refreshAccessToken(oauthDeps, { refresh_token, client_id })
        res.set('Cache-Control', 'no-store').json(result)
      } else {
        res.status(400).json({ error: 'unsupported_grant_type' })
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Token exchange failed'
      res.status(400).json({ error: 'invalid_grant', error_description: message })
    }
  })

  router.post('/revoke', express.urlencoded({ extended: false }), async (req: Request, res: Response) => {
    const { token, client_id } = req.body ?? {}
    if (typeof token !== 'string' || typeof client_id !== 'string') {
      res.status(400).json({ error: 'invalid_request' })
      return
    }
    await revokeConnectionByToken(oauthDeps, token, client_id)
    res.setHeader('Cache-Control', 'no-store')
    res.status(200).end()
  })

  const connectionOwner = async (req: Request): Promise<string | null> => {
    const header = req.headers.authorization
    if (!deps.auth || typeof header !== 'string' || !header.startsWith('Bearer ')) return null
    try {
      const user = await authenticate(deps.auth, header.slice(7))
      if (!user || (await centralDb.getPasswordResetId(user))) return null
      return (await centralDb.isUsernameDeleted(user)) ? null : user
    } catch {
      return null
    }
  }

  router.get<Record<string, never>, OAuthConnectionsResponse | BaseResponse>(
    '/oauth/connections',
    async (req, res) => {
      const user = await connectionOwner(req)
      if (!user) return res.status(401).json({ success: false, error: 'Unauthorized' })
      res.setHeader('Cache-Control', 'no-store')
      res.json({ success: true, connections: await centralDb.listOAuthConnections(user) })
    },
  )

  router.post<Record<string, never>, BaseResponse, RevokeOAuthConnectionBody>(
    '/oauth/connections/revoke',
    express.json(),
    validateBody(revokeOAuthConnectionBodySchema),
    async (req, res) => {
      const user = await connectionOwner(req)
      if (!user) return res.status(401).json({ success: false, error: 'Unauthorized' })
      await revokeConnection(oauthDeps, user, req.body.client_id)
      res.setHeader('Cache-Control', 'no-store')
      res.json({ success: true })
    },
  )

  // Dynamic client registration (RFC 7591)
  router.post('/register', express.json(), async (req: Request, res: Response) => {
    const { client_name, redirect_uris } = req.body ?? {}

    if (!client_name || !redirect_uris || !Array.isArray(redirect_uris) || redirect_uris.length === 0) {
      res.status(400).json({
        error: 'invalid_client_metadata',
        error_description: 'client_name and redirect_uris are required',
      })
      return
    }

    try {
      const result = await registerClient(oauthDeps, {
        client_name,
        redirect_uris,
      })

      res.status(201).json(result)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Registration failed'
      res.status(400).json({ error: 'invalid_client_metadata', error_description: message })
    }
  })

  return router
}
