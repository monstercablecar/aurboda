import { completeOAuthBodySchema } from '@aurboda/api-spec'
import { urlencoded, type Express } from 'express'

import type { ActivityNotifier } from '../services/deduction-queue.ts'
import type { AnyMiddleware } from '../typed-router.ts'

import { withUserTransaction } from '../db/connection.ts'
import { wahooClient } from '../integrations/wahoo/client.ts'
import { withingsClient } from '../integrations/withings/client.ts'
import { constantTimeEqual } from '../services/constant-time.ts'
import { importMeasurements, importWorkouts } from '../services/device-imports.ts'
import { deviceGrants, deviceLinks } from '../services/device-links.ts'
import { deviceQueue } from '../services/device-queue.ts'
import { validateBody } from '../validation.ts'
type Source = 'withings' | 'wahoo'
const credentials = (prefix: string) => async () => {
  const clientId = process.env[prefix + '_CLIENT']
  const clientSecret = process.env[prefix + '_SECRET']
  return clientId && clientSecret ? { clientId, clientSecret } : null
}
export function registerDeviceRoutes(
  app: Express,
  auth: AnyMiddleware,
  base: string,
  notify: ActivityNotifier,
  allowed: (user: string) => Promise<boolean>,
) {
  const clients = {
    withings: withingsClient(credentials('WITHINGS'), base, deviceGrants('withings')),
    wahoo: wahooClient(credentials('WAHOO'), base, {
      ...deviceGrants('wahoo'),
      onUserAuthenticated: async () => {
        throw new Error('Missing grant storage')
      },
    }),
  }
  const queue = deviceQueue()
  const locked = <T>(source: Source, user: string, action: () => Promise<T>) =>
    withUserTransaction(user, async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtext(current_database()),hashtext($1))', [
        'device:' + source,
      ])
      return action()
    })
  const exclusive = <T>(source: Source, user: string, action: () => Promise<T>) =>
    queue.exclusive(source + ':' + user, () => locked(source, user, action))
  const pull = async (source: Source, user: string, id?: number, expected?: string) => {
    if (!(await allowed(user))) return null
    const linked = await deviceLinks.id(source, user)
    if (!linked || (expected !== undefined && linked !== expected)) return null
    return source === 'withings'
      ? { imported: await importMeasurements(user, clients.withings, notify), skipped: 0 }
      : importWorkouts(user, clients.wahoo, notify, id)
  }
  for (const source of ['withings', 'wahoo'] as const) {
    const client = clients[source]
    const path = '/auth/' + source
    app.get(path + 'cb', client.authCb)
    app.get(path + '/connect', auth, client.getAuthorizeUrl)
    app.get(path + '/status', auth, async (req, res) => {
      res
        .set('Cache-Control', 'no-store')
        .json({ configured: await client.isConfigured(), connected: await client.isConnected(req.user!) })
    })
    app.post(path + '/complete', auth, validateBody(completeOAuthBodySchema), async (req, res) => {
      const result = await exclusive(source, req.user!, () =>
        client.complete(req.user!, req.body.code, req.body.state),
      )
      res
        .status(result?.ok ? 200 : 400)
        .json(
          result?.ok
            ? { success: true }
            : { success: false, error: 'Connection failed. Check the signed-in account and try again.' },
        )
    })
    app.post(path + '/disconnect', auth, async (req, res) => {
      const result = await exclusive(source, req.user!, async () => {
        await client.disconnect(req.user!)
        await deviceLinks.remove(source, req.user!)
        return true
      })
      res.status(result ? 200 : 409).json({ success: !!result })
    })
    app.post('/sync/' + source, auth, async (req, res) => {
      const result = await exclusive(source, req.user!, () => pull(source, req.user!)).catch(() => null)
      res.status(result ? 200 : 409).json({ success: !!result, ...result })
    })
  }
  const schedule = (source: Source, user: string, expected: string, id?: number) =>
    queue.enqueue(source + ':' + user, expected + ':' + (id ?? ''), async () => {
      if (source === 'withings') await new Promise((resolve) => setTimeout(resolve, 5000))
      return locked(source, user, () => pull(source, user, id, expected))
    })
  app.get('/webhooks/withings', (_req, res) => {
    res.status(200).end()
  })
  app.post('/webhooks/withings', urlencoded({ extended: false, limit: '16kb' }), async (req, res) => {
    const id = String(req.body?.userid ?? '')
    if (!/^\d{1,30}$/.test(id) || typeof req.query.token !== 'string') {
      res.sendStatus(200)
      return
    }
    const user = await deviceLinks.user('withings', id)
    if (user && (await clients.withings.isNotifyTokenValid(user, req.query.token))) {
      res.sendStatus(schedule('withings', user, id) ? 200 : 503)
      return
    }
    res.sendStatus(200)
  })
  app.post('/webhooks/wahoo', async (req, res) => {
    const secret = process.env.WAHOO_WEBHOOK_TOKEN
    const body = req.body
    if (
      !secret ||
      typeof body?.webhook_token !== 'string' ||
      !constantTimeEqual(body.webhook_token, secret)
    ) {
      res.sendStatus(401)
      return
    }
    const id = workoutId(body.workout_summary)
    if (
      (body.event ?? body.event_type) !== 'workout_summary' ||
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      !Number.isSafeInteger(body.user?.id)
    ) {
      res.sendStatus(200)
      return
    }
    const user = await deviceLinks.user('wahoo', String(body.user.id))
    res.sendStatus(user && !schedule('wahoo', user, String(body.user.id), id) ? 503 : 200)
  })
}

function workoutId(summary?: { workout_id?: number; workout?: { id?: number } }) {
  return summary?.workout_id ?? summary?.workout?.id ?? 0
}
