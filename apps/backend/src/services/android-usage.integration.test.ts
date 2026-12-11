import type { RequestHandler } from 'express'

import express from 'express'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'

import { getActivityWatchDevices } from '../db/activitywatch.ts'
import { _setDbForUser, query } from '../db/connection.ts'
import { createRolePool } from '../db/pool.ts'
import { getProductivity } from '../db/productivity.ts'
import { processActivityWatchEvents } from '../integrations/activitywatch/sync.ts'
import { createAndroidUsageRouter, createManualActivityWatchRouter } from '../routes/android-usage-router.ts'
import { createProductivityRouter } from '../routes/productivity-router.ts'
import {
  createTestDatabase,
  cleanTestDb,
  getTestUser,
  startTestDb,
  stopTestDb,
} from '../test/db-test-helper.ts'
import { importAndroidUsage, getAndroidUsageStatus, getAndroidUsageAppLabels } from './android-usage.ts'
import { getProductivityCoverage } from './queries/productivity-coverage.ts'
beforeAll(startTestDb, 120000)
afterAll(stopTestDb, 120000)
beforeEach(async () => {
  await cleanTestDb()
  await query(getTestUser(), 'DELETE FROM android_usage_observations')
  await query(getTestUser(), 'DELETE FROM activitywatch_observations')
}, 120000)
const body = {
  device_id: '11111111-1111-4111-8111-111111111111',
  batch_id: '22222222-2222-4222-8222-222222222222',
  sessions: [
    {
      package_name: 'test.app',
      app_label: 'Test',
      start: '2026-01-01T12:00:00.123Z',
      end: '2026-01-01T12:01:00.248Z',
      end_reason: 2,
      parser_version: 1 as const,
    },
  ],
}
const auth: RequestHandler = (req, res, next) => {
  if (req.headers.authorization !== 'Bearer synthetic') {
    res.status(401).end()
    return
  }
  req.user = getTestUser()
  next()
}
const app = express()
app.use(express.json())
app.use('/sync/android-usage', createAndroidUsageRouter(auth))
app.use('/sync/activitywatch/import', createManualActivityWatchRouter(auth))
app.use('/productivity', createProductivityRouter(auth))
test('native REST persists exact sessions idempotently and serves charts without connecting ActivityWatch', async () => {
  expect((await request(app).post('/sync/android-usage').send(body)).status).toBe(401)
  for (let i = 0; i < 2; i++) {
    expect(
      (await request(app).post('/sync/android-usage').set('Authorization', 'Bearer synthetic').send(body))
        .body,
    ).toMatchObject({ success: true, batch_id: body.batch_id, records_stored: 1 })
  }
  const raw = await query(getTestUser(), 'SELECT * FROM android_usage_observations')
  expect(raw.rows).toHaveLength(1)
  expect(raw.rows[0].observation).toEqual(body.sessions[0])
  expect((await getAndroidUsageStatus(getTestUser())).devices[0].sessions_total).toBe(1)
  const top = await request(app)
    .get('/productivity/top-apps')
    .set('Authorization', 'Bearer synthetic')
    .query({ start: '2026-01-01T00:00:00Z', end: '2026-01-02T00:00:00Z' })
  expect(top.status).toBe(200)
  expect(top.body.data.items).toEqual([{ name: 'test.app', display_name: 'Test', hours: 0 }])
  expect(await getActivityWatchDevices(getTestUser())).toEqual([])
  const records = await getProductivity(getTestUser(), new Date('2026-01-01'), new Date('2026-01-02'))
  expect(records).toHaveLength(1)
  expect(records[0].source).toBe('android_usage')
  const chart = await request(app)
    .get('/productivity/bucketed')
    .set('Authorization', 'Bearer synthetic')
    .query({ start: '2026-01-01T00:00:00Z', end: '2026-01-02T00:00:00Z', bucket: '1d' })
  expect(chart.status).toBe(200)
  expect(chart.body.buckets.some((b: { total_sec: number }) => b.total_sec > 60)).toBe(true)
})
test('multiple devices retain independent observations while aggregate overlap is counted once', async () => {
  await importAndroidUsage(getTestUser(), body)
  await importAndroidUsage(getTestUser(), { ...body, device_id: '33333333-3333-4333-8333-333333333333' })
  await processActivityWatchEvents(
    getTestUser(),
    [
      {
        app: 'test.app',
        timestamp: body.sessions[0].start,
        duration: 60.125,
        source_event_id: '1',
        bucket_id: 'aw-test',
      },
    ],
    'phone',
    true,
  )
  expect((await getAndroidUsageStatus(getTestUser())).devices).toHaveLength(2)
  const chart = await request(app)
    .get('/productivity/bucketed')
    .set('Authorization', 'Bearer synthetic')
    .query({ start: '2026-01-01T00:00:00Z', end: '2026-01-02T00:00:00Z', bucket: '1d' })
  expect(chart.body.buckets.reduce((s: number, b: { total_sec: number }) => s + b.total_sec, 0)).toBeCloseTo(
    60.125,
  )
})
test('manual ActivityWatch replay neither duplicates nor overwrites existing original observation', async () => {
  const event = {
    app: 'Original',
    timestamp: body.sessions[0].start,
    duration: 60.125,
    source_event_id: '1',
    bucket_id: 'aw-test',
    source_instance: 'created',
  }
  await processActivityWatchEvents(getTestUser(), [event], 'phone', true)
  for (let i = 0; i < 2; i++) {
    expect(
      (
        await request(app)
          .post('/sync/activitywatch/import')
          .set('Authorization', 'Bearer synthetic')
          .send({
            device_name: 'phone',
            is_mobile: true,
            events: [
              { ...event, app: 'Overwrite', duration: 900 },
              { ...event, source_event_id: '2', timestamp: '2026-01-01T13:00:00Z' },
            ],
          })
      ).body.success,
    ).toBe(true)
  }
  const rows = (await query(getTestUser(), 'SELECT * FROM activitywatch_observations ORDER BY event_id')).rows
  expect(rows).toHaveLength(2)
  expect(rows[0].app).toBe('Original')
  expect(rows[0].duration_sec).toBe(60.125)
})

test('identical device and session identities stay isolated between accounts', async () => {
  const other = await createTestDatabase()
  const pool = createRolePool({ connectionString: other.uri, max: 2 })
  _setDbForUser('native-other', pool)
  try {
    await importAndroidUsage(getTestUser(), body)
    expect((await getAndroidUsageStatus('native-other')).devices).toEqual([])
    expect(await getAndroidUsageAppLabels('native-other', ['test.app'])).toEqual(new Map())
    await importAndroidUsage('native-other', {
      ...body,
      sessions: [{ ...body.sessions[0], app_label: 'Other account label', end: '2026-01-01T12:02:00Z' }],
    })
    await importAndroidUsage('native-other', {
      ...body,
      sessions: [{ ...body.sessions[0], start: '2000-01-01T12:00:00Z', end: '2000-01-01T13:00:00Z' }],
    })
    expect((await getProductivityCoverage('native-other')).earliest).toBe('2000-01-01T12:00:00.000Z')
    expect((await getProductivityCoverage(getTestUser())).earliest).toBe(body.sessions[0].start)
    expect(await getAndroidUsageAppLabels(getTestUser(), ['test.app'])).toEqual(
      new Map([['test.app', 'Test']]),
    )
    expect(await getAndroidUsageAppLabels('native-other', ['test.app'])).toEqual(
      new Map([['test.app', 'Other account label']]),
    )
    expect(
      (await query(getTestUser(), 'SELECT observation FROM android_usage_observations')).rows[0].observation
        .end,
    ).toBe(body.sessions[0].end)
  } finally {
    await pool.end()
    await other.drop()
  }
})

test('native replay retractions retain observations, retry safely and preserve user deletions', async () => {
  const user = getTestUser()
  await importAndroidUsage(user, body)
  const retract = { ...body, sessions: [{ ...body.sessions[0], retracted: true }] }
  await importAndroidUsage(user, retract)
  await importAndroidUsage(user, retract)
  expect((await query(user, 'SELECT * FROM android_usage_observations')).rows).toHaveLength(1)
  expect(await getProductivity(user, new Date('2026-01-01'), new Date('2026-01-02'))).toHaveLength(0)
  await importAndroidUsage(user, body)
  expect(await getProductivity(user, new Date('2026-01-01'), new Date('2026-01-02'))).toHaveLength(1)
  await query(user, "UPDATE productivity SET deleted_at=NOW() WHERE source='android_usage'")
  await importAndroidUsage(user, retract)
  await importAndroidUsage(user, body)
  expect(await getProductivity(user, new Date('2026-01-01'), new Date('2026-01-02'))).toHaveLength(0)
})

test('cross-midnight retraction removes derived usage on both days and retains the original interval', async () => {
  const user = getTestUser()
  const session = { ...body.sessions[0], start: '2026-01-01T23:50:00Z', end: '2026-01-02T00:10:00Z' }
  const batch = { ...body, sessions: [session] }
  await importAndroidUsage(user, batch)
  expect(await getProductivity(user, new Date('2026-01-01'), new Date('2026-01-03'))).toHaveLength(1)
  const retracted = { ...batch, sessions: [{ ...session, retracted: true }] }
  await importAndroidUsage(user, retracted)
  await importAndroidUsage(user, retracted)
  for (const day of ['2026-01-01', '2026-01-02']) {
    const start = new Date(day)
    expect(await getProductivity(user, start, new Date(start.getTime() + 86400000))).toHaveLength(0)
  }
  const rows = (await query(user, 'SELECT observation FROM android_usage_observations')).rows
  expect(rows).toHaveLength(1)
  expect(rows[0].observation).toMatchObject({ start: session.start, end: session.end, retracted: true })
})

test('labels come from the latest valid saved native observation without changing raw history', async () => {
  const user = getTestUser()
  await importAndroidUsage(user, {
    ...body,
    sessions: [
      body.sessions[0],
      {
        ...body.sessions[0],
        app_label: '  Current app name  ',
        start: '2026-01-02T12:00:00Z',
        end: '2026-01-02T13:00:00Z',
      },
      {
        ...body.sessions[0],
        app_label: ' \t\n ',
        start: '2026-01-03T12:00:00Z',
        end: '2026-01-03T13:00:00Z',
      },
      {
        ...body.sessions[0],
        app_label: undefined,
        start: '2026-01-04T12:00:00Z',
        end: '2026-01-04T13:00:00Z',
      },
      {
        ...body.sessions[0],
        app_label: 'Retracted label',
        retracted: true,
        start: '2026-01-05T12:00:00Z',
        end: '2026-01-05T13:00:00Z',
      },
      {
        ...body.sessions[0],
        app_label: '\u00a0',
        start: '2026-01-06T12:00:00Z',
        end: '2026-01-06T13:00:00Z',
      },
      {
        ...body.sessions[0],
        app_label: '\ufeff',
        start: '2026-01-07T12:00:00Z',
        end: '2026-01-07T13:00:00Z',
      },
      {
        ...body.sessions[0],
        package_name: 'blank.package',
        app_label: '\u00a0',
        start: '2026-01-01T14:00:00Z',
        end: '2026-01-01T14:01:00Z',
      },
      {
        ...body.sessions[0],
        package_name: 'blank.package',
        app_label: '\ufeff',
        start: '2026-01-01T14:02:00Z',
        end: '2026-01-01T14:03:00Z',
      },
      {
        ...body.sessions[0],
        package_name: 'unknown.package',
        app_label: undefined,
        start: '2026-01-01T13:00:00Z',
        end: '2026-01-01T13:01:00Z',
      },
    ],
  })
  const before = (
    await query(user, 'SELECT * FROM android_usage_observations ORDER BY package_name, start_time')
  ).rows
  expect(
    await getAndroidUsageAppLabels(user, ['test.app', 'unknown.package', 'missing.package', 'blank.package']),
  ).toEqual(new Map([['test.app', 'Current app name']]))
  expect(await getAndroidUsageAppLabels(user, [])).toEqual(new Map())
  const top = await request(app)
    .get('/productivity/top-apps')
    .set('Authorization', 'Bearer synthetic')
    .query({ start: '2026-01-01T00:00:00Z', end: '2026-01-02T00:00:00Z' })
  expect(top.status).toBe(200)
  expect(top.body.data.items).toContainEqual({ name: 'test.app', display_name: 'Current app name', hours: 0 })
  expect(top.body.data.items).toContainEqual({ name: 'unknown.package', hours: 0 })
  expect(top.body.data.items).toContainEqual({ name: 'blank.package', hours: 0 })
  expect(
    (await query(user, 'SELECT * FROM android_usage_observations ORDER BY package_name, start_time')).rows,
  ).toEqual(before)
})

test('stored usage coverage authenticates, includes old imported history, and excludes deleted rows', async () => {
  await request(app).get('/productivity/coverage').expect(401)
  const empty = await request(app)
    .get('/productivity/coverage')
    .set('Authorization', 'Bearer synthetic')
    .expect(200)
  expect(empty.body).toEqual({ success: true, data: { earliest: null, latest: null } })
  await importAndroidUsage(getTestUser(), body)
  await processActivityWatchEvents(
    getTestUser(),
    [
      {
        app: 'Old imported app',
        timestamp: '2009-03-14T18:00:00Z',
        duration: 60,
        source_event_id: '1',
        bucket_id: 'aw-old-test',
      },
    ],
    'old-device',
    true,
  )
  await query(
    getTestUser(),
    `INSERT INTO productivity(source, activity, start_time, end_time, duration_sec, deleted_at)
    VALUES('rescuetime', 'Deleted history', '1990-01-01T12:00:00Z', '1990-01-01T12:01:00Z', 60, NOW())`,
  )
  const before = (await query(getTestUser(), 'SELECT * FROM productivity ORDER BY id')).rows
  const coverage = await request(app)
    .get('/productivity/coverage')
    .set('Authorization', 'Bearer synthetic')
    .expect(200)
  expect(coverage.body).toEqual({
    success: true,
    data: { earliest: '2009-03-14T18:00:00.000Z', latest: body.sessions[0].end },
  })
  expect((await query(getTestUser(), 'SELECT * FROM productivity ORDER BY id')).rows).toEqual(before)
})
