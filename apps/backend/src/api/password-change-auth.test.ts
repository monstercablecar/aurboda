import express from 'express'
import supertest from 'supertest'
import { expect, test, vi } from 'vitest'

import type * as Db from '../db/index.ts'

vi.mock('../db/index.ts', async (original) => ({
  ...(await original<typeof Db>()),
  migrateSchemaIfNeeded: vi.fn(async () => {}),
}))

import type { CentralDb } from '../services/central-db.ts'

import { createAuth } from '../auth.ts'
import { httpError, isHttpError } from '../http-error.ts'
import { createMcpRouter } from '../mcp.ts'
import { createAuthMiddleware } from './middleware.ts'

const codec = createAuth('0123456789abcdef0123456789abcdef')
const id = '00000000-0000-4000-8000-000000000001'
const resetToken = codec.createPasswordResetToken('alice', id)
const fullToken = codec.createToken('alice')
const setup = () => {
  let pending: string | null = id
  let unavailable = false
  const state = vi.fn(async () => {
    if (unavailable) throw new Error('synthetic database outage')
    return pending
  })
  const app = express()
  const auth = createAuthMiddleware(codec, httpError(401, 'Unauthorized'), state)
  app.get('/private', auth, (_req, res) => res.json({ success: true }))
  app.all('/account/password', auth, (req, res) =>
    res.json({ success: true, username: req.user, reset_id: req.passwordResetId }),
  )
  // Media routes first resolve their scoped cookie into the original bearer, then call shared auth.
  app.get(
    '/resources/content',
    (req, _res, next) => {
      req.headers.authorization = `Bearer ${fullToken}`
      next()
    },
    auth,
    (_req, res) => res.json({ success: true }),
  )
  app.use(
    '/mcp',
    createMcpRouter(codec, {
      centralDb: {
        getPasswordResetId: state,
        authTransaction: async (run: (tx: unknown) => Promise<unknown>) =>
          run({
            query: async () => {
              if (unavailable) throw new Error('synthetic database outage')
              return { rows: pending ? [] : [{ username: 'alice' }] }
            },
          }),
      } as unknown as CentralDb,
    }),
  )
  app.use(((err, _req, res, _next) =>
    res
      .status(isHttpError(err) ? err.status : 500)
      .json({ error: err.message })) as express.ErrorRequestHandler)
  return {
    app,
    state,
    setPending: (value: string | null) => {
      pending = value
    },
    setUnavailable: () => {
      unavailable = true
    },
  }
}

test('pending full sessions and temporary-password sessions cannot use private APIs or media', async () => {
  const { app } = setup()
  for (const token of [fullToken, resetToken]) {
    const result = await supertest(app).get('/private').set('Authorization', `Bearer ${token}`)
    expect(result.status).toBe(403)
    expect(result.body.code).toBe('password_change_required')
    expect(
      (await supertest(app).get('/account/password').set('Authorization', `Bearer ${token}`)).status,
    ).toBe(200)
    expect(
      (await supertest(app).put('/account/password').set('Authorization', `Bearer ${token}`)).status,
    ).toBe(200)
    expect(
      (await supertest(app).post('/account/password').set('Authorization', `Bearer ${token}`)).status,
    ).toBe(403)
  }
  expect((await supertest(app).get('/resources/content')).status).toBe(403)
})

test('reset-only credentials never promote after completion and are invalidated by a subsequent reset', async () => {
  const { app, setPending } = setup()
  setPending(null)
  expect(
    (await supertest(app).get('/account/password').set('Authorization', `Bearer ${resetToken}`)).status,
  ).toBe(401)
  expect(
    (await supertest(app).get('/account/password').set('Authorization', `Bearer ${fullToken}`)).status,
  ).toBe(200)
  setPending('00000000-0000-4000-8000-000000000002')
  expect(
    (await supertest(app).put('/account/password').set('Authorization', `Bearer ${resetToken}`)).status,
  ).toBe(401)
})

test('status lookup is fresh for each request and fails closed without reflecting errors', async () => {
  const { app, state, setUnavailable } = setup()
  await supertest(app).get('/account/password').set('Authorization', `Bearer ${fullToken}`)
  await supertest(app).get('/account/password').set('Authorization', `Bearer ${fullToken}`)
  expect(state).toHaveBeenCalledTimes(2)
  setUnavailable()
  const result = await supertest(app).get('/private').set('Authorization', `Bearer ${fullToken}`)
  expect(result.status).toBe(503)
  expect(result.text).not.toContain('synthetic database outage')
})

test('MCP refuses pending AES and OAuth sessions, reset-only tokens and store outages', async () => {
  const { app, setUnavailable } = setup()
  const message = { jsonrpc: '2.0', id: 1, method: 'tools/list' }
  for (const [token, status] of [
    [fullToken, 403],
    ['aur_at_synthetic', 401],
  ] as const) {
    expect(
      (await supertest(app).post('/mcp').set('Authorization', `Bearer ${token}`).send(message)).status,
    ).toBe(status)
  }
  expect(
    (await supertest(app).post('/mcp').set('Authorization', `Bearer ${resetToken}`).send(message)).status,
  ).toBe(401)
  setUnavailable()
  expect(
    (await supertest(app).post('/mcp').set('Authorization', `Bearer ${fullToken}`).send(message)).status,
  ).toBe(503)
})
