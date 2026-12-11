import express from 'express'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { Writable } from 'node:stream'
import { gunzipSync } from 'node:zlib'
import pg from 'pg'
import sharp from 'sharp'
import supertest from 'supertest'
import { afterAll, beforeAll, beforeEach, expect, inject, test } from 'vitest'

import type { AnyMiddleware } from '../typed-router.ts'

import { userDbName } from '../db/index.ts'
import { createRolePool, withTransaction, type UserDb } from '../db/pool.ts'
import { createFeedbackRouter } from '../routes/feedback-router.ts'
import { createTestDatabase, type TestDatabase } from '../test/db-test-helper.ts'
import { createCentralDb } from './central-db.ts'
import { CREATE_FEEDBACK_TABLES } from './central-feedback.ts'
import { streamUserDump } from './export-dump.ts'
import { createFeedbackService, sanitizeFeedbackImages } from './feedback.ts'

let database: TestDatabase
let pool: UserDb
let app: express.Express
let service: ReturnType<typeof createFeedbackService>
let png: Buffer
let db: ReturnType<typeof createCentralDb>
const body = (extra: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  category: 'bug' as const,
  title: 'Synthetic feedback marker',
  message: 'FEEDBACK_PRIVATE_MARKER_73',
  ...extra,
})
const auth: AnyMiddleware = (req, res, next) => {
  const user = req.headers.authorization?.replace('Bearer ', '')
  if (!user) {
    res.status(401).json({ success: false })
    return
  }
  req.user = user
  next()
}
const makeApp = () => {
  const server = express()
  server.use(express.json())
  server.use('/feedback', createFeedbackRouter(auth, db))
  server.use(
    (
      err: Error & { status?: number },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      res.status(err.status ?? 500).json({ error: err.message })
    },
  )
  return server
}
const send = (user: string, fields = body(), images: Buffer[] = []) => {
  let request = supertest(app).post('/feedback').set('Authorization', `Bearer ${user}`)
  for (const [key, value] of Object.entries(fields)) request = request.field(key, String(value))
  for (const image of images) {
    request = request.attach('screenshots', image, {
      filename: 'private-original-name.png',
      contentType: 'image/png',
    })
  }
  return request
}
beforeAll(async () => {
  database = await createTestDatabase()
  pool = createRolePool({ connectionString: database.uri, max: 6 })
  await pool.query('CREATE TABLE admins(username TEXT PRIMARY KEY)')
  await pool.query(CREATE_FEEDBACK_TABLES)
  await pool.query(CREATE_FEEDBACK_TABLES)
  db = createCentralDb({ getClient: async () => pool, withTransaction: (fn) => withTransaction(pool, fn) })
  service = createFeedbackService(db)
  png = await sharp({ create: { width: 12, height: 12, channels: 3, background: '#135790' } })
    .png()
    .withMetadata({ exif: { IFD0: { Artist: 'PRIVATE_EXIF_MARKER' } } })
    .toBuffer()
}, 120000)
beforeEach(async () => {
  await pool.query('TRUNCATE feedback_attachments,feedback_submissions,admins')
  await pool.query("INSERT INTO admins VALUES('admin')")
  app = makeApp()
})
afterAll(async () => {
  await pool?.end()
  await database?.drop()
})

test('authenticated multipart submission gets a private receipt and admin sees sanitized screenshot', async () => {
  const fields = body()
  const response = await send('alice', fields, [png]).expect(201)
  expect(response.body).toEqual({ success: true, id: fields.id })
  expect(response.headers['cache-control']).toBe('private, no-store')
  const inbox = await supertest(app).get('/feedback').set('Authorization', 'Bearer admin').expect(200)
  const item = inbox.body.items[0]
  expect(item).toMatchObject({ ...fields, submitted_by: 'alice', status: 'new' })
  expect(JSON.stringify(item)).not.toContain('data_base64')
  const image = await supertest(app)
    .get('/feedback/screenshots/' + item.attachments[0].id)
    .set('Authorization', 'Bearer admin')
    .expect(200)
  expect(image.headers['content-type']).toBe('image/webp')
  expect(image.headers['x-content-type-options']).toBe('nosniff')
  const metadata = await sharp(image.body).metadata()
  expect(metadata.exif).toBeUndefined()
  expect(metadata.format).toBe('webp')
  expect(item.attachments[0].filename).toBe('screenshot-1.webp')
  expect(JSON.stringify(item)).not.toContain('private-original-name')
})
test.each(['bug', 'feature', 'general'])('supports the %s category', async (category) => {
  await send('alice', body({ category })).expect(201)
})
test('idempotent concurrent retries persist one submission and one attachment', async () => {
  const fields = body()
  await Promise.all([send('alice', fields, [png]).expect(201), send('alice', fields, [png]).expect(201)])
  expect((await pool.query('SELECT * FROM feedback_submissions')).rows).toHaveLength(1)
  expect((await pool.query('SELECT * FROM feedback_attachments')).rows).toHaveLength(1)
  await send('bob', fields, [png]).expect(409)
})
test.each(['/feedback', '/feedback/export', '/feedback/screenshots/00000000-0000-4000-8000-000000000000'])(
  'rejects anonymous, ordinary and demoted accounts at %s',
  async (path) => {
    await supertest(app).get(path).expect(401)
    await supertest(app).get(path).set('Authorization', 'Bearer alice').expect(403)
    await pool.query("DELETE FROM admins WHERE username='admin'")
    await supertest(app).get(path).set('Authorization', 'Bearer admin').expect(403)
  },
)
test('server-derived attribution cannot be replaced; invalid fields and identifiers fail', async () => {
  await send('alice', body({ submitted_by: 'admin' })).expect(400)
  await send('alice', body({ category: 'secret' })).expect(400)
  await send('alice', body({ message: ' ' })).expect(400)
  await supertest(app).get('/feedback?before=invalid').set('Authorization', 'Bearer admin').expect(400)
  await supertest(app)
    .patch('/feedback/nope')
    .set('Authorization', 'Bearer admin')
    .send({ status: 'resolved' })
    .expect(400)
  await supertest(app).get('/feedback/screenshots/nope').set('Authorization', 'Bearer admin').expect(400)
})
test('admin can review status; other and demoted accounts cannot update', async () => {
  const fields = body()
  await send('alice', fields).expect(201)
  await supertest(app)
    .patch('/feedback/' + fields.id)
    .set('Authorization', 'Bearer alice')
    .send({ status: 'resolved' })
    .expect(403)
  await supertest(app)
    .patch('/feedback/' + fields.id)
    .set('Authorization', 'Bearer admin')
    .send({ status: 'reviewing' })
    .expect(200)
  expect((await service.list('admin', {})).items[0].status).toBe('reviewing')
  await pool.query("DELETE FROM admins WHERE username='admin'")
  await supertest(app)
    .patch('/feedback/' + fields.id)
    .set('Authorization', 'Bearer admin')
    .send({ status: 'resolved' })
    .expect(403)
})
test('invalid, active, oversized, animated and excessive images persist nothing', async () => {
  for (const bytes of [
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    Buffer.from('not an image'),
    Buffer.alloc(3 * 1024 * 1024 + 1),
  ]) {
    await send('alice', body(), [bytes]).expect((res) => expect([400, 413]).toContain(res.status))
  }
  await send('alice', body(), [png, png, png, png]).expect(400)
  expect((await pool.query('SELECT * FROM feedback_submissions')).rows).toHaveLength(0)
  const large = await sharp({ create: { width: 4100, height: 4100, channels: 3, background: '#123456' } })
    .png()
    .toBuffer()
  await expect(sanitizeFeedbackImages([{ buffer: large }])).rejects.toMatchObject({ status: 400 })
})
test('rolling daily quota is durable and shared across concurrent requests', async () => {
  await pool.query(
    `INSERT INTO feedback_submissions(id,category,title,message,submitted_by) SELECT gen_random_uuid(),'general','a','b','alice' FROM generate_series(1,9)`,
  )
  const responses = await Promise.all([
    send('alice').then((r) => r.status),
    send('alice').then((r) => r.status),
  ])
  expect(responses.sort()).toEqual([201, 429])
  await send('bob').expect(201)
  expect(
    (await pool.query("SELECT count(*)::int AS n FROM feedback_submissions WHERE submitted_by='alice'"))
      .rows[0].n,
  ).toBe(10)
})
test('database rollback removes partial submission and attachments', async () => {
  const fields = body()
  await pool.query(
    `ALTER TABLE feedback_attachments ADD CONSTRAINT reject_fixture CHECK(filename <> 'screenshot-2.webp')`,
  )
  try {
    await expect(service.submit('alice', fields, [{ buffer: png }, { buffer: png }])).rejects.toThrow()
  } finally {
    await pool.query('ALTER TABLE feedback_attachments DROP CONSTRAINT reject_fixture')
  }
  expect((await pool.query('SELECT * FROM feedback_submissions')).rows).toHaveLength(0)
  expect((await pool.query('SELECT * FROM feedback_attachments')).rows).toHaveLength(0)
})
test('filtered pagination preserves order and complete export includes all pages and image bytes', async () => {
  const fields = body()
  await send('alice', fields, [png]).expect(201)
  await pool.query(
    `INSERT INTO feedback_submissions(id,category,title,message,submitted_by) SELECT gen_random_uuid(),'feature','Synthetic feature','details','bob' FROM generate_series(1,30)`,
  )
  const first = await service.list('admin', {})
  expect(first.items).toHaveLength(25)
  expect(first.next_cursor).toBeTruthy()
  const second = await service.list('admin', { before: first.next_cursor ?? undefined })
  expect(second.items).toHaveLength(6)
  expect(new Set([...first.items, ...second.items].map((item) => item.id)).size).toBe(31)
  expect((await service.list('admin', { category: 'bug' })).items).toHaveLength(1)
  const response = await supertest(app)
    .get('/feedback/export')
    .set('Authorization', 'Bearer admin')
    .expect(200)
  expect(response.headers['content-disposition']).toContain('.json')
  expect(response.headers['cache-control']).toBe('private, no-store')
  expect(response.body.submissions).toHaveLength(31)
  const attachment = response.body.submissions.find((s: { id: string }) => s.id === fields.id).attachments[0]
  expect(await sharp(Buffer.from(attachment.data_base64, 'base64')).metadata()).toMatchObject({
    format: 'webp',
    width: 12,
    height: 12,
  })
})
test('export uses one consistent snapshot while new feedback arrives and cancels on demotion', async () => {
  await send('alice', body()).expect(201)
  let output = ''
  let inserted = false
  await service.exportAll('admin', async (chunk) => {
    output += chunk
    if (!inserted) {
      inserted = true
      await service.submit('bob', body(), [])
    }
  })
  expect(JSON.parse(output).submissions).toHaveLength(1)
  let chunks = 0
  await expect(
    service.exportAll('admin', async () => {
      if (++chunks === 1) await pool.query("DELETE FROM admins WHERE username='admin'")
    }),
  ).rejects.toMatchObject({ status: 403 })
  expect(chunks).toBe(1)
})
test('export cancellation releases its transaction and does not alter feedback', async () => {
  await send('alice').expect(201)
  await expect(
    service.exportAll('admin', async () => {
      throw new Error('disconnected')
    }),
  ).rejects.toThrow('disconnected')
  expect((await service.list('admin', {})).items).toHaveLength(1)
})
test('actual personal SQL dumps for submitter and admin exclude all feedback data and screenshots', async () => {
  const accountNames = [
    'feedback_health_' + randomUUID().slice(0, 8),
    'feedback_admin_' + randomUUID().slice(0, 8),
  ]
  const uri = new URL(inject('pgAdminUri')!)
  const admin = new pg.Client({ connectionString: uri.toString() })
  await admin.connect()
  try {
    for (const user of accountNames) {
      await admin.query(`CREATE ROLE "${user}"`)
      await admin.query(`CREATE DATABASE "${userDbName(user)}" OWNER "${user}"`)
      const ownUri = new URL(uri)
      ownUri.pathname = '/' + userDbName(user)
      const own = new pg.Client({ connectionString: ownUri.toString() })
      await own.connect()
      try {
        await own.query('SET ROLE "' + user + '"')
        await own.query(
          "CREATE TABLE private_health(value text); INSERT INTO private_health VALUES('OWN_HEALTH_SENTINEL')",
        )
      } finally {
        await own.end()
      }
    }
    await pool.query('INSERT INTO admins VALUES($1)', [accountNames[1]])
    for (const user of accountNames) await service.submit(user, body(), [{ buffer: png }])
    const attachment = (await pool.query('SELECT content FROM feedback_attachments LIMIT 1')).rows[0]
      .content as Buffer
    for (const user of accountNames) {
      const parts: Buffer[] = []
      const out = new Writable({
        write(chunk, _encoding, callback) {
          parts.push(Buffer.from(chunk))
          callback()
        },
      })
      await streamUserDump({
        user,
        out,
        spawn: (_command, args, env) =>
          process.env.FEEDBACK_LOCAL_DUMP === '1'
            ? spawn('pg_dump', args, {
                env: {
                  ...env,
                  PGHOST: uri.hostname,
                  PGPORT: uri.port,
                  PGPASSWORD: decodeURIComponent(uri.password),
                },
                stdio: ['ignore', 'pipe', 'pipe'],
              })
            : spawn(
                process.env.FEEDBACK_TEST_CONTAINER_RUNTIME ?? 'docker',
                [
                  'exec',
                  '-e',
                  'PGPASSWORD=' + decodeURIComponent(uri.password),
                  inject('pgContainerId')!,
                  'pg_dump',
                  ...args,
                ],
                { env, stdio: ['ignore', 'pipe', 'pipe'] },
              ),
        conn: { user: decodeURIComponent(uri.username) },
      })
      const dump = gunzipSync(Buffer.concat(parts)).toString()
      expect(dump).toContain('OWN_HEALTH_SENTINEL')
      expect(dump).not.toContain('FEEDBACK_PRIVATE_MARKER_73')
      expect(dump).not.toContain('feedback_submissions')
      expect(dump).not.toContain(attachment.toString('hex'))
    }
  } finally {
    for (const user of accountNames) {
      await admin.query(`DROP DATABASE IF EXISTS "${userDbName(user)}" WITH (FORCE)`)
      await admin.query(`DROP ROLE IF EXISTS "${user}"`)
    }
    await admin.end()
  }
}, 60000)

test('changed retry payload is rejected without pretending the edit was received', async () => {
  const fields = body()
  await send('alice', fields, [png]).expect(201)
  await send('alice', { ...fields, message: 'Changed after network ambiguity' }, [png]).expect(409)
  expect((await service.list('admin', {})).items[0].message).toBe(fields.message)
})
test('the global submission cap applies across users and preserves existing feedback', async () => {
  await pool.query(
    `INSERT INTO feedback_submissions(id,category,title,message,submitted_by) SELECT gen_random_uuid(),'general','a','b','many-users-'||n FROM generate_series(1,10000) n`,
  )
  await send('alice').expect(507)
  expect((await pool.query('SELECT count(*)::int AS n FROM feedback_submissions')).rows[0].n).toBe(10000)
})
