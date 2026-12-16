import { addMinutes, isBefore, isFuture, subDays } from 'date-fns'

import type { ProductivityRecord } from '../../db/types.ts'

import { withUserTransaction } from '../../db/connection.ts'
import {
  getScreentimeCategories,
  getSyncState,
  insertProductivity,
  type SyncState,
  upsertSyncState,
} from '../../db/index.ts'
import {
  auditScreentimeRebuild,
  lockScreentimeSpans,
  rebuildScreentimeSpansInTransaction,
} from '../../services/rebuild-screentime-spans.ts'
import { categorizeRecords, compileRules } from '../../services/screentime-categories.ts'
import { rescuetimeClient } from './client.ts'

/** Default start date for historical sync (30 days back) */
const DEFAULT_SYNC_HISTORY_DAYS = 30

/** Backoff intervals for rate limiting (in minutes) */
const RATE_LIMIT_BACKOFF = [1, 5, 15, 60]

export const calculateRetryAfter = (attemptCount = 0): Date => {
  const backoffIndex = Math.min(attemptCount, RATE_LIMIT_BACKOFF.length - 1)
  return addMinutes(new Date(), RATE_LIMIT_BACKOFF[backoffIndex])
}

export const isRateLimited = (syncState: SyncState | null): boolean => {
  if (!syncState?.retry_after) return false
  return syncState.status === 'rate_limited' && isFuture(syncState.retry_after)
}

export interface SyncResult {
  records_processed: number
  status: 'success' | 'skipped' | 'error' | 'rate_limited'
  error?: string
  retry_after?: Date
}

export const storeRescueTimeRecords = async (user: string, records: ProductivityRecord[], end: Date) => {
  const spans = await withUserTransaction(user, async (tx) => {
    await lockScreentimeSpans(tx)
    const categories = await getScreentimeCategories(tx)
    categorizeRecords(records, compileRules(categories))
    await insertProductivity(user, records, tx)
    const result = await rebuildScreentimeSpansInTransaction(tx)
    await upsertSyncState(tx, {
      data_type: 'productivity',
      provider: 'rescuetime',
      status: 'idle',
      last_sync_time: end,
    })
    return result
  })
  await auditScreentimeRebuild(user, spans)
}

export const syncRescueTimeData = async (
  user: string,
  apiKey: string,
  options: { fullResync?: boolean; startDate?: Date } = {},
): Promise<SyncResult> => {
  const dataType = 'productivity'

  const syncState = await getSyncState(user, 'rescuetime', dataType)

  if (isRateLimited(syncState)) {
    return {
      records_processed: 0,
      retry_after: syncState!.retry_after,
      status: 'skipped',
    }
  }

  const end = new Date()
  let start: Date

  if (options.fullResync || !syncState?.last_sync_time) {
    start = options.startDate || subDays(end, DEFAULT_SYNC_HISTORY_DAYS)
  } else {
    start = syncState.last_sync_time
  }

  await upsertSyncState(user, {
    data_type: dataType,
    provider: 'rescuetime',
    status: 'syncing',
    sync_start_date: start,
  })

  try {
    const client = rescuetimeClient(apiKey)
    const data = await client.getIntervalData(start, end)

    const productivityRecords: ProductivityRecord[] = data.map((r) => ({
      activity: r.activity,
      category: r.category,
      duration_sec: r.duration,
      end_time: r.endTime,
      is_mobile: r.mobile,
      productivity: r.productivity,
      source: 'rescuetime' as const,
      start_time: r.startTime,
    }))

    await storeRescueTimeRecords(user, productivityRecords, end)

    return {
      records_processed: productivityRecords.length,
      status: 'success',
    }
  } catch (error: unknown) {
    const axiosError = error as { response?: { status?: number } }

    if (axiosError.response?.status === 429) {
      const retryAfter = calculateRetryAfter()
      await upsertSyncState(user, {
        data_type: dataType,
        error_message: 'Rate limited by RescueTime API',
        provider: 'rescuetime',
        retry_after: retryAfter,
        status: 'rate_limited',
      })

      return {
        records_processed: 0,
        retry_after: retryAfter,
        status: 'rate_limited',
      }
    }

    const errorMessage = error instanceof Error ? error.message : 'Unknown error'
    await upsertSyncState(user, {
      data_type: dataType,
      error_message: errorMessage,
      provider: 'rescuetime',
      status: 'error',
    })

    return {
      error: errorMessage,
      records_processed: 0,
      status: 'error',
    }
  }
}

export const needsSync = (syncState: SyncState | null, thresholdMinutes: number): boolean => {
  if (!syncState?.last_sync_time) return true
  const threshold = addMinutes(syncState.last_sync_time, thresholdMinutes)
  return isBefore(threshold, new Date())
}
