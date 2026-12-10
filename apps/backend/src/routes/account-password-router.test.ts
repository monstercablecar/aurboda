import express, { type RequestHandler } from 'express'
import supertest from 'supertest'
import { describe, expect, test, vi } from 'vitest'

import type { AccountPasswords } from '../services/account-passwords.ts'
import type { CentralDb } from '../services/central-db.ts'

import { createAdminMiddleware } from '../api/middleware.ts'
import { createRateLimits } from '../api/rate-limit-middleware.ts'
import { createAccountPasswordRouter } from './account-password-router.ts'

const setup = () => {
  const passwords = {
    getPasswordResetId: async () => null,
    changeAccountPassword: vi.fn<AccountPasswords['changeAccountPassword']>().mockResolvedValue({ ok: true }),
    resetAccountPassword: vi.fn<AccountPasswords['resetAccountPassword']>().mockResolvedValue({ ok: true }),
  }
  const audit = vi.fn().mockResolvedValue(undefined)
  const central = { isAdmin: vi.fn(async (user: string) => user === 'alice') }
  const admin = createAdminMiddleware(
    central as unknown as CentralDb,
    new Error('Unauthenticated'),
    new Error('Forbidden'),
  )
  const authenticate: RequestHandler = (req, res, next) => {
    const user = req.get('authorization')
    if (!user) {
      res.status(401).json({ success: false })
      return
    }
    req.user = user
    next()
  }
  const limits = createRateLimits({
    now: () => 0,
    clientIp: () => undefined,
    accountOf: () => undefined,
    uploadLimiter: { take: () => ({ allowed: true }) },
  })
  const app = express()
    .use(express.json())
    .use(createAccountPasswordRouter(authenticate, admin, passwords, limits.failedLogins, audit))
  app.use(((error, _req, res, _next) => {
    res.status(403).json({ error: error.message, success: false })
  }) as express.ErrorRequestHandler)
  return { app, passwords, audit, central }
}

const body = { confirm_username: 'bobby', new_password: 'synthetic new password' }
const selfBody = { current_password: 'synthetic old password', new_password: body.new_password }

describe('administrator password reset', () => {
  test('anonymous, ordinary and revoked admins cannot reset', async () => {
    const { app, central, passwords } = setup()
    expect((await supertest(app).post('/admin/users/bobby/password').send(body)).status).toBe(401)
    expect(
      (await supertest(app).post('/admin/users/bobby/password').set('authorization', 'bobby').send(body))
        .status,
    ).toBe(403)
    central.isAdmin.mockResolvedValue(false)
    expect(
      (await supertest(app).post('/admin/users/bobby/password').set('authorization', 'alice').send(body))
        .status,
    ).toBe(403)
    expect(passwords.resetAccountPassword).not.toHaveBeenCalled()
  })

  test('requires matching account confirmation and bounded, nonempty password', async () => {
    const { app, passwords } = setup()
    for (const invalid of [
      { ...body, confirm_username: 'alice' },
      { ...body, new_password: '' },
      { ...body, new_password: 'x'.repeat(1025) },
      { ...body, new_password: 'a\0b' },
    ]) {
      expect(
        (await supertest(app).post('/admin/users/bobby/password').set('authorization', 'alice').send(invalid))
          .status,
      ).toBe(400)
    }
    expect(passwords.resetAccountPassword).not.toHaveBeenCalled()
  })

  test('passes exact target and password, records no credentials and returns no session', async () => {
    const { app, passwords, audit } = setup()
    const response = await supertest(app)
      .post('/admin/users/bobby/password')
      .set('authorization', 'alice')
      .send(body)
    expect(response.body).toEqual({ success: true })
    expect(passwords.resetAccountPassword).toHaveBeenCalledWith('alice', 'bobby', body.new_password)
    expect(JSON.stringify(audit.mock.calls)).not.toContain(body.new_password)
    expect(audit).toHaveBeenCalledWith('bobby', 'auth', 'Password reset by administrator', {
      actor: 'alice',
      target: 'bobby',
    })
  })

  test('limits resets per administrator', async () => {
    const { app, passwords } = setup()
    for (let i = 0; i < 10; i++) {
      expect(
        (await supertest(app).post('/admin/users/bobby/password').set('authorization', 'alice').send(body))
          .status,
      ).toBe(200)
    }
    const response = await supertest(app)
      .post('/admin/users/bobby/password')
      .set('authorization', 'alice')
      .send(body)
    expect(response.status).toBe(429)
    expect(response.headers['retry-after']).toBeTruthy()
    expect(passwords.resetAccountPassword).toHaveBeenCalledTimes(10)
  })

  test('reports database failure generically without audit or credential reflection', async () => {
    const { app, passwords, audit } = setup()
    passwords.resetAccountPassword.mockRejectedValue(new Error(body.new_password))
    const response = await supertest(app)
      .post('/admin/users/bobby/password')
      .set('authorization', 'alice')
      .send(body)
    expect(response.status).toBe(503)
    expect(JSON.stringify(response.body)).not.toContain(body.new_password)
    expect(audit).not.toHaveBeenCalled()
  })
})

describe('self-service password change', () => {
  test('requires authentication and uses only the authenticated account', async () => {
    const { app, passwords } = setup()
    expect((await supertest(app).put('/account/password').send(selfBody)).status).toBe(401)
    expect(
      (
        await supertest(app)
          .put('/account/password')
          .set('authorization', 'bobby')
          .send({ ...selfBody, username: 'alice' })
      ).status,
    ).toBe(200)
    expect(passwords.changeAccountPassword).toHaveBeenCalledWith(
      'bobby',
      selfBody.current_password,
      selfBody.new_password,
      undefined,
    )
  })

  test('wrong current passwords cause backoff, with no unlimited guessing route', async () => {
    const { app, passwords } = setup()
    passwords.changeAccountPassword.mockResolvedValue({
      error: 'Current password is incorrect.',
      ok: false,
      status: 401,
    })
    for (let i = 0; i < 6; i++) {
      expect(
        (await supertest(app).put('/account/password').set('authorization', 'bobby').send(selfBody)).status,
      ).toBe(401)
    }
    expect(
      (await supertest(app).put('/account/password').set('authorization', 'bobby').send(selfBody)).status,
    ).toBe(429)
    expect(passwords.changeAccountPassword).toHaveBeenCalledTimes(6)
  })

  test('admin reset clears the same failed-login backoff', async () => {
    const { app, passwords } = setup()
    passwords.changeAccountPassword.mockResolvedValue({ error: 'Wrong', ok: false, status: 401 })
    for (let i = 0; i < 6; i++) {
      await supertest(app).put('/account/password').set('authorization', 'bobby').send(selfBody)
    }
    await supertest(app).post('/admin/users/bobby/password').set('authorization', 'alice').send(body)
    passwords.changeAccountPassword.mockResolvedValue({ ok: true })
    expect(
      (await supertest(app).put('/account/password').set('authorization', 'bobby').send(selfBody)).status,
    ).toBe(200)
  })

  test('outages do not count as wrong passwords or expose request values', async () => {
    const { app, passwords } = setup()
    passwords.changeAccountPassword.mockRejectedValue(new Error(selfBody.current_password))
    for (let i = 0; i < 7; i++) {
      const response = await supertest(app)
        .put('/account/password')
        .set('authorization', 'bobby')
        .send(selfBody)
      expect(response.status).toBe(503)
      expect(JSON.stringify(response.body)).not.toContain(selfBody.current_password)
    }
  })
})
