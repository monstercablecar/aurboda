import express from 'express'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import request from 'supertest'
import { afterAll, beforeAll, expect, test } from 'vitest'

import { androidUpdates } from './android-updates.ts'

const app = express()
let root: string
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'update-test-'))
  await writeFile(join(root, 'aurboda.apk'), 'example')
  await writeFile(join(root, 'version.json'), '{"versionCode":42}')
  await writeFile(join(root, 'other.txt'), 'private')
  app.use(
    androidUpdates(
      (req, res, next) => (req.headers.authorization ? next() : res.sendStatus(401)),
      (req, res, next) => (req.headers.authorization === 'admin' ? next() : res.sendStatus(403)),
      root,
    ),
  )
})
afterAll(async () => {
  if (root) await rm(root, { recursive: true })
})
test.each(['/version.json', '/aurboda.apk'])(
  'only signed-in administrators may download %s',
  async (path) => {
    await request(app).get(path).expect(401)
    await request(app).get(path).set('Authorization', 'member').expect(403)
    const response = await request(app).get(path).set('Authorization', 'admin').expect(200)
    expect(response.headers['cache-control']).toContain('no-store')
    expect(response.headers['content-length']).toBe(path.endsWith('apk') ? '7' : '18')
  },
)
test('other mounted files are never served', async () => {
  await request(app).get('/other.txt').set('Authorization', 'admin').expect(404)
})
