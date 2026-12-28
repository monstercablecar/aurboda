import type { Express, Request, Response } from 'express'

import type { CentralDb } from '../services/central-db.ts'
import type { AnyMiddleware } from '../typed-router.ts'

import { httpError } from '../http-error.ts'
import { manageKeys, validChange } from '../services/upload-keys.ts'

export function registerUploadKeys(app: Express, auth: AnyMiddleware, db: CentralDb) {
  const handle = async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store')
    const parent = req.headers.authorization?.slice(7)
    if (!parent || !req.user) throw httpError(401, 'Sign in first')
    const user = req.user
    const result = await db.authTransaction(async (tx) => {
      const keys = await manageKeys(tx, user, parent)
      if (!keys) throw httpError(401, 'Sign in again')
      if (req.method === 'GET') return { keys: await keys.list() }
      const id = req.params.id
      if (
        req.method !== 'POST' &&
        (typeof id !== 'string' || !/^([a-f0-9]{8})-([a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))
      ) {
        throw httpError(400, 'Invalid key')
      }
      if (req.method === 'DELETE') return { changed: await keys.revoke(String(id)) }
      const body: unknown = req.body
      if (!validChange(body)) throw httpError(400, 'Choose a source and an expiry between 1 and 3650 days')
      if (req.method === 'PATCH') return { changed: await keys.update(String(id), body) }
      if (req.method !== 'POST') throw httpError(405, 'Method not allowed')
      const created = await keys.create(body)
      if (!created) throw httpError(409, 'Remove an old key first')
      return created
    })
    if ('changed' in result && !result.changed) throw httpError(404, 'Key unavailable')
    res.json({ success: true, ...result })
  }
  app.get('/auth/upload-keys', auth, handle)
  app.post('/auth/upload-keys', auth, handle)
  app.patch('/auth/upload-keys/:id', auth, handle)
  app.delete('/auth/upload-keys/:id', auth, handle)
}
