/** First-access history uses the same account transaction and allocator as live imports. */
import { query, withUserTransaction } from '../db/connection.ts'
import { getScreentimeCategories, getSyncState, upsertSyncState } from '../db/index.ts'
import { lockScreentimeSpans, rebuildScreentimeSpansInTransaction } from './rebuild-screentime-spans.ts'

export interface BackfillResult {
  created: number
  skipped: boolean
  reason?: 'already_completed' | 'no_categories' | 'no_records'
}
const BACKFILL_DATA_TYPE = 'screentime_backfill'

export const backfillScreentimeActivities = (user: string): Promise<BackfillResult> =>
  withUserTransaction(user, async (tx) => {
    await lockScreentimeSpans(tx)
    const state = await getSyncState(tx, 'aurboda', BACKFILL_DATA_TYPE)
    if (state?.status === 'idle' && state.last_sync_time) {
      return { created: 0, reason: 'already_completed', skipped: true }
    }
    const categories = await getScreentimeCategories(tx)
    const hasRecords =
      categories.length > 0 &&
      (
        await query(
          tx,
          'SELECT 1 FROM productivity WHERE resolved_category IS NOT NULL AND deleted_at IS NULL LIMIT 1',
        )
      ).rows.length > 0
    let result: BackfillResult
    if (!categories.length) result = { created: 0, reason: 'no_categories', skipped: true }
    else if (!hasRecords) result = { created: 0, reason: 'no_records', skipped: true }
    else result = { created: (await rebuildScreentimeSpansInTransaction(tx)).upserted, skipped: false }
    await upsertSyncState(tx, {
      data_type: BACKFILL_DATA_TYPE,
      last_sync_time: new Date(),
      provider: 'aurboda',
      status: 'idle',
    })
    return result
  })
