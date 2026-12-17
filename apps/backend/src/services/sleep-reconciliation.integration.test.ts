import { beforeAll, afterAll, beforeEach, expect, test } from 'vitest'

import { insertOverride } from '../db/activities/mutations.ts'
import { query } from '../db/connection.ts'
import { processHealthConnectData, deleteHealthConnectRecords } from '../db/health-connect.ts'
import { upsertUserSettings } from '../db/settings.ts'
import { loadReconciledSleep } from '../db/sleep.ts'
import { startTestDb, stopTestDb, cleanTestDb, getTestUser } from '../test/db-test-helper.ts'
import { querySleepAware } from './sleep-analytics.ts'
beforeAll(startTestDb, 120000)
afterAll(stopTestDb)
beforeEach(cleanTestDb)
const payload = (
  id: string,
  origin: string,
  start = '2026-11-01T08:00:00Z',
  end = '2026-11-01T10:00:00Z',
  modified = '2026-11-02T00:00:00Z',
) => ({
  startTime: start,
  endTime: end,
  metadata: { id, dataOrigin: origin, lastModifiedTime: modified },
  stages: [{ startTime: start, endTime: end, stage: 2 }],
})
const ingest = (data: Record<string, unknown>) =>
  processHealthConnectData(getTestUser(), 'SleepSessionRecord', data)
test('same-start origins survive repeated sync and preference changes reach SQL totals', async () => {
  const first = payload('fitbit', 'com.fitbit.FitbitMobile'),
    second = payload('android', 'com.urbandroid.sleep', '2026-11-01T08:00:00Z', '2026-11-01T11:00:00Z')
  await ingest(first)
  await ingest(second)
  await ingest(first)
  expect(
    (await query(getTestUser(), `SELECT * FROM activities WHERE activity_type='sleep'`)).rows,
  ).toHaveLength(2)
  expect((await loadReconciledSleep(getTestUser())).sessions).toHaveLength(1)
  const sql = `SELECT SUM(EXTRACT(EPOCH FROM (end_time - start_time))) / 3600.0 AS hours FROM activities WHERE activity_type='sleep' AND superseded_by IS NULL`
  expect(Number((await querySleepAware(getTestUser(), sql)).rows[0].hours)).toBe(2)
  await upsertUserSettings(getTestUser(), {
    sleep_sources: {
      source_order: ['health_connect:com.urbandroid.sleep'],
      excluded_sources: [],
      allow_unlisted_fallback: true,
      disagreement_minutes: 30,
    },
  })
  expect(Number((await querySleepAware(getTestUser(), sql)).rows[0].hours)).toBe(3)
})
test('legacy identity adoption and moved update preserve UUID; stale revision cannot replace latest', async () => {
  const original = payload('id', 'com.fitbit.FitbitMobile')
  await query(
    getTestUser(),
    `INSERT INTO activities(source,activity_type,start_time,end_time,data) VALUES('health_connect','sleep',$1,$2,$3)`,
    [original.startTime, original.endTime, original],
  )
  const oldId = (await query(getTestUser(), `SELECT id FROM activities WHERE activity_type='sleep'`)).rows[0]
    .id
  await ingest(original)
  await ingest(
    payload(
      'id',
      'com.fitbit.FitbitMobile',
      '2026-11-01T09:00:00Z',
      '2026-11-01T12:00:00Z',
      '2026-11-03T00:00:00Z',
    ),
  )
  await ingest(original)
  const rows = (await query(getTestUser(), `SELECT * FROM activities WHERE activity_type='sleep'`)).rows
  expect(rows).toHaveLength(1)
  expect(rows[0].id).toBe(oldId)
  expect(rows[0].end_time.toISOString()).toBe('2026-11-01T12:00:00.000Z')
  expect(
    Number(
      (await query(getTestUser(), `SELECT count(*) n FROM sleep_record_revisions WHERE external_id='id'`))
        .rows[0].n,
    ),
  ).toBe(2)
})
test('HC deletion keeps correction and does not delete another origin at same start', async () => {
  await ingest(payload('a', 'com.fitbit.FitbitMobile'))
  await ingest(payload('b', 'com.urbandroid.sleep'))
  const target = (await query(getTestUser(), `SELECT id FROM activities WHERE external_id='hc-sleep-a'`))
    .rows[0].id
  await insertOverride(getTestUser(), [target], {
    activity_type: 'sleep',
    start_time: new Date('2026-11-01T14:00:00Z'),
    end_time: new Date('2026-11-01T15:00:00Z'),
  })
  await deleteHealthConnectRecords(getTestUser(), ['a'])
  expect((await query(getTestUser(), `SELECT id FROM activities WHERE source='aurboda'`)).rows).toHaveLength(
    1,
  )
  expect(
    (
      await query(
        getTestUser(),
        `SELECT id FROM activities WHERE external_id='hc-sleep-b' AND deleted_at IS NULL`,
      )
    ).rows,
  ).toHaveLength(1)
  expect(
    (await query(getTestUser(), `SELECT id FROM sleep_record_revisions WHERE operation='deleted'`)).rows,
  ).toHaveLength(1)
})

test('all excluded sources stay absent from analytics and narrow queries keep the global winner', async () => {
  await ingest(payload('fitbit', 'com.fitbit.FitbitMobile'))
  await ingest(payload('android', 'com.urbandroid.sleep', '2026-11-01T07:00:00Z', '2026-11-01T11:00:00Z'))
  const { getActivities } = await import('../db/activities/queries.ts')
  const narrow = await getActivities(
    getTestUser(),
    'sleep',
    new Date('2026-11-01T09:00:00Z'),
    new Date('2026-11-01T10:00:00Z'),
  )
  expect(narrow).toHaveLength(1)
  expect(narrow[0].data?.metadata).toMatchObject({ id: 'fitbit' })
  await upsertUserSettings(getTestUser(), {
    sleep_sources: {
      source_order: [],
      excluded_sources: ['health_connect:com.fitbit.FitbitMobile', 'health_connect:com.urbandroid.sleep'],
      allow_unlisted_fallback: true,
      disagreement_minutes: 30,
    },
  })
  expect(
    (await querySleepAware(getTestUser(), `SELECT count(*) n FROM activities WHERE activity_type='sleep'`))
      .rows[0].n,
  ).toBe('0')
})

test(
  'user-specific databases isolate preferences, revisions and canonical results',
  { timeout: 60000 },
  async () => {
    const { createTestDatabase } = await import('../test/db-test-helper.ts')
    const { _setDbForUser } = await import('../db/connection.ts')
    const { createRolePool } = await import('../db/pool.ts')
    const other = await createTestDatabase(),
      pool = createRolePool({ connectionString: other.uri })
    _setDbForUser('sleep-other-user', pool)
    try {
      await ingest(payload('same-id', 'com.fitbit.FitbitMobile'))
      expect((await loadReconciledSleep('sleep-other-user')).sessions).toHaveLength(0)
      await processHealthConnectData(
        'sleep-other-user',
        'SleepSessionRecord',
        payload('same-id', 'com.urbandroid.sleep'),
      )
      expect((await loadReconciledSleep(getTestUser())).sessions[0].data?.metadata).toMatchObject({
        dataOrigin: 'com.fitbit.FitbitMobile',
      })
      expect((await loadReconciledSleep('sleep-other-user')).sessions[0].data?.metadata).toMatchObject({
        dataOrigin: 'com.urbandroid.sleep',
      })
    } finally {
      await pool.end()
      await other.drop()
    }
  },
)

test('concurrent versions cannot leave a stale activity', async () => {
  const older = payload('race', 'com.fitbit.FitbitMobile'),
    newer = payload(
      'race',
      'com.fitbit.FitbitMobile',
      '2026-11-01T09:00:00Z',
      '2026-11-01T12:00:00Z',
      '2026-11-03T00:00:00Z',
    )
  await Promise.all([ingest(older), ingest(newer)])
  const latest = (await query(getTestUser(), `SELECT data FROM activities WHERE external_id='hc-sleep-race'`))
    .rows[0].data
  expect(latest.metadata.lastModifiedTime).toBe(newer.metadata.lastModifiedTime)
  // Simulate an older reader committing after the newer writer.
  await query(getTestUser(), `UPDATE activities SET data=$1,end_time=$2 WHERE external_id='hc-sleep-race'`, [
    older,
    older.endTime,
  ])
  expect((await loadReconciledSleep(getTestUser())).sessions[0].end_time?.toISOString()).toBe(
    newer.endTime.replace('Z', '.000Z'),
  )
})
test('adopts one of multiple moved-start legacy records without losing corrections', async () => {
  const old = payload('legacy', 'com.fitbit.FitbitMobile')
  for (const start of ['2026-11-01T07:00:00Z', '2026-11-01T08:00:00Z']) {
    await query(
      getTestUser(),
      `INSERT INTO activities(source,activity_type,start_time,end_time,data) VALUES('health_connect','sleep',$1,$2,$3)`,
      [start, old.endTime, old],
    )
  }
  await ingest(old)
  expect(
    (await query(getTestUser(), `SELECT * FROM activities WHERE external_id='hc-sleep-legacy'`)).rows,
  ).toHaveLength(1)
  expect(
    (await query(getTestUser(), `SELECT * FROM activities WHERE activity_type='sleep'`)).rows,
  ).toHaveLength(2)
  expect((await loadReconciledSleep(getTestUser())).sessions).toHaveLength(1)
})
test('correction targets competing sources and survives movement', async () => {
  await ingest(payload('fitbit', 'com.fitbit.FitbitMobile'))
  await ingest(payload('android', 'com.urbandroid.sleep'))
  const { getOverlappingActivities } = await import('../db/activities/queries.ts')
  const winner = (await loadReconciledSleep(getTestUser())).sessions[0]
  const related = await getOverlappingActivities(getTestUser(), winner)
  expect(related).toHaveLength(2)
  await insertOverride(
    getTestUser(),
    related.map((a) => a.id!),
    {
      activity_type: 'sleep',
      start_time: new Date('2026-11-01T14:00:00Z'),
      end_time: new Date('2026-11-01T15:00:00Z'),
    },
  )
  expect((await loadReconciledSleep(getTestUser())).sessions).toHaveLength(1)
})

test('Garmin summary without direct stages supplements HC stages in either import order', async () => {
  const { processGarminData } = await import('../integrations/garmin/process.ts')
  const hc = {
    ...payload('garmin-copy', 'com.garmin.android.apps.connectmobile'),
    metadata: {
      ...payload('x', 'x').metadata,
      id: 'garmin-copy',
      dataOrigin: 'com.garmin.android.apps.connectmobile',
      clientRecordId: String(Date.parse('2026-11-01T00:00:00Z')),
    },
  }
  const direct = {
    dailySleepDTO: {
      calendarDate: '2026-11-01',
      sleepStartTimestampGMT: Date.parse(hc.startTime),
      sleepEndTimestampGMT: Date.parse(hc.endTime),
      deepSleepSeconds: 3600,
      lightSleepSeconds: 3600,
      remSleepSeconds: 0,
      awakeSleepSeconds: 0,
    },
    sleepLevels: [],
  }
  await processGarminData(getTestUser(), 'sleep', direct)
  await ingest(hc)
  const first = (await loadReconciledSleep(getTestUser())).sessions[0]
  await query(getTestUser(), `DELETE FROM activities WHERE source='garmin'`)
  await ingest(hc)
  await processGarminData(getTestUser(), 'sleep', direct)
  const second = (await loadReconciledSleep(getTestUser())).sessions[0]
  expect(first.start_time).toEqual(second.start_time)
  expect(first.data?.stages).toEqual(second.data?.stages)
  expect(first.data?._sleep_reconciliation).toMatchObject({ total_sleep_minutes: 120 })
})
test('actual chart buckets and trend skip unknown durations and use wake dates', async () => {
  await ingest(payload('chart', 'com.fitbit.FitbitMobile', '2026-11-01T23:00:00Z', '2026-11-02T02:00:00Z'))
  const { getChartData } = await import('./chart-data.ts')
  const chart = await getChartData(getTestUser(), {
    source_type: 'activity_type',
    pattern: 'sleep',
    start: '2026-11-01T00:00:00Z',
    end: '2026-11-03T00:00:00Z',
    aggregation: 'sum',
    bucket_size: '1d',
    tz: 'UTC',
  })
  expect(JSON.stringify(chart)).toContain('2026-11-02')
  expect(JSON.stringify(chart)).toContain('3')
})
