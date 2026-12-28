import { query } from './connection.ts'

export const getLiveCalendarEvents = async (
  user: string,
  calendarName: string,
): Promise<{ external_id: string; start_time: Date; end_time: Date | null }[]> => {
  const result = await query<{ external_id: string; start_time: Date; end_time: Date | null }>(
    user,
    `SELECT external_id, start_time, end_time FROM activities
      WHERE source = 'calendar' AND deleted_at IS NULL AND external_id IS NOT NULL
        AND data->>'calendar_name' = $1`,
    [calendarName],
  )
  return result.rows
}

export const softDeleteCalendarEventsRemovedFromFeed = async (
  user: string,
  externalIds: string[],
  calendarName: string,
): Promise<number> => {
  if (externalIds.length === 0) return 0
  const result = await query(
    user,
    `UPDATE activities
        SET deleted_at = NOW(), data = COALESCE(data, '{}'::jsonb) || '{"removed_from_feed": true}'::jsonb
      WHERE source = 'calendar' AND data->>'calendar_name' = $2 AND external_id = ANY($1::text[]) AND deleted_at IS NULL`,
    [externalIds, calendarName],
  )
  return result.rowCount ?? 0
}

export const restoreCalendarEventsBackInFeed = async (
  user: string,
  externalIds: string[],
): Promise<number> => {
  if (externalIds.length === 0) return 0
  const result = await query(
    user,
    `UPDATE activities SET deleted_at = NULL, data = data - 'removed_from_feed'
      WHERE source = 'calendar' AND external_id = ANY($1::text[])
        AND deleted_at IS NOT NULL AND data ? 'removed_from_feed'`,
    [externalIds],
  )
  return result.rowCount ?? 0
}
