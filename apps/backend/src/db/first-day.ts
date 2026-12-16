import { query } from './connection.ts'

const firstDayOf = async (user: string, sql: string, params: unknown[]): Promise<string | undefined> => {
  const result = await query<{ first_day: string | null }>(user, sql, params)
  return result.rows[0]?.first_day ?? undefined
}

const liveActivitySql = 'deleted_at IS NULL AND superseded_by IS NULL'

export const getFirstActivityDay = (user: string, types: string[], tz: string): Promise<string | undefined> =>
  types.length === 0
    ? Promise.resolve(undefined)
    : firstDayOf(
        user,
        `SELECT to_char(min(start_time) AT TIME ZONE $2::text, 'YYYY-MM-DD') AS first_day
           FROM activities
          WHERE activity_type = ANY($1::text[]) AND ${liveActivitySql}`,
        [types, tz],
      )

export const getFirstMetricDay = (
  user: string,
  metric: string,
  sources: string[] | null,
  tz: string,
): Promise<string | undefined> =>
  firstDayOf(
    user,
    `SELECT to_char(min(time) AT TIME ZONE $2::text, 'YYYY-MM-DD') AS first_day
       FROM time_series
      WHERE metric = $1 AND deleted_at IS NULL${sources ? ' AND source = ANY($3::text[])' : ''}`,
    sources ? [metric, tz, sources] : [metric, tz],
  )
