import type { WahooClient, WahooWorkout } from '../integrations/wahoo/client.ts'
import type { WithingsClient } from '../integrations/withings/client.ts'
import type { ActivityNotifier } from './deduction-queue.ts'
import type { FitActivity } from './fit-parser.ts'

import { withUserTransaction } from '../db/connection.ts'
import { insertTimeSeries } from '../db/time-series.ts'
import { WITHINGS_MEASURE_TYPE_IDS, withingsMeasurePoints } from '../integrations/withings/process.ts'
import { readActivityFile } from './activity-file-reader.ts'
import { safeFetchGet } from './safe-fetch.ts'

export async function importMeasurements(user: string, client: WithingsClient, notify: ActivityNotifier) {
  const token = await client.getAccessToken(user)
  const enddate = Math.floor(Date.now() / 1000)
  const groups = await client.getMeasureGroups(
    token,
    { startdate: enddate - 90 * 86400, enddate },
    WITHINGS_MEASURE_TYPE_IDS,
  )
  const points = withingsMeasurePoints(groups)
  await withUserTransaction(user, async (tx) => {
    for (let i = 0; i < points.length; i += 1000) await insertTimeSeries(tx, points.slice(i, i + 1000))
  })
  if (points.length) notify(user, '*', new Date((enddate - 90 * 86400) * 1000), new Date(enddate * 1000))
  return points.length
}

export async function saveWorkout(
  user: string,
  id: number,
  activities: FitActivity[],
  notify: ActivityNotifier,
) {
  const saved = await withUserTransaction(user, async (tx) => {
    const inserted = []
    for (const [index, activity] of activities.entries()) {
      const result = await tx.query(
        `INSERT INTO activities(source,external_id,activity_type,start_time,end_time,title,data)
 VALUES ('wahoo',$1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,
        [
          String(id) + '-' + index,
          activity.activity_type,
          activity.start_time,
          activity.end_time,
          activity.title,
          JSON.stringify(activity.data),
        ],
      )
      if (!result.rows.length) continue
      for (let i = 0; i < activity.timeSeries.length; i += 1000) {
        await insertTimeSeries(
          tx,
          activity.timeSeries.slice(i, i + 1000).map((point) => ({ ...point, source: 'wahoo' as const })),
        )
      }
      inserted.push(activity)
    }
    return inserted
  })
  for (const a of saved) notify(user, a.activity_type, a.start_time, a.end_time)
  return saved.length
}
async function downloadWorkout(workout: WahooWorkout) {
  const url = URL.parse(workout.workout_summary?.file?.url ?? '')
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) return []
  const response = await safeFetchGet<Buffer>(url.href, {
    responseType: 'arraybuffer',
    signal: AbortSignal.timeout(15000),
    decompress: false,
    headers: { 'Accept-Encoding': 'identity' },
  })
  return readActivityFile('fit', response.data)
}

export async function importWorkouts(
  user: string,
  client: WahooClient,
  notify: ActivityNotifier,
  id?: number,
) {
  const token = await client.getAccessToken(user)
  const workouts =
    id === undefined
      ? (await client.listWorkouts(token, 1, 10)).body.workouts
      : [(await client.getWorkout(token, id)).body]
  let imported = 0,
    skipped = 0
  for (const workout of workouts.slice(0, 10)) {
    if (!Number.isSafeInteger(workout.id) || workout.id <= 0) {
      skipped++
      continue
    }
    try {
      const activities = await downloadWorkout(workout)
      if (!activities.length) {
        skipped++
        continue
      }
      imported += await saveWorkout(user, workout.id, activities, notify)
    } catch {
      skipped++
    }
  }
  return { imported, skipped }
}
