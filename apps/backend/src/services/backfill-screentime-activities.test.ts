import { beforeEach, expect, test, vi } from 'vitest'
const tx = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('../db/connection.ts', () => ({
  query: vi.fn(),
  withUserTransaction: (_user: string, run: (tx: unknown) => unknown) => run(tx),
}))
vi.mock('../db/index.ts', () => ({
  getSyncState: vi.fn(),
  getScreentimeCategories: vi.fn(),
  upsertSyncState: vi.fn(),
}))
vi.mock('./rebuild-screentime-spans.ts', () => ({
  lockScreentimeSpans: vi.fn(),
  rebuildScreentimeSpansInTransaction: vi.fn(),
}))
import { query } from '../db/connection.ts'
import { getSyncState, getScreentimeCategories, upsertSyncState } from '../db/index.ts'
import { backfillScreentimeActivities } from './backfill-screentime-activities.ts'
import { rebuildScreentimeSpansInTransaction } from './rebuild-screentime-spans.ts'
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getSyncState).mockResolvedValue(null)
  vi.mocked(getScreentimeCategories).mockResolvedValue([{}] as never)
  vi.mocked(query).mockResolvedValue({ rows: [{}] } as never)
  vi.mocked(rebuildScreentimeSpansInTransaction).mockResolvedValue({
    upserted: 2,
    removed: 0,
    deduplicated: 0,
  })
})
test('already-completed history is not rebuilt or re-marked', async () => {
  vi.mocked(getSyncState).mockResolvedValue({ status: 'idle', last_sync_time: new Date() } as never)
  expect(await backfillScreentimeActivities('synthetic')).toEqual({
    created: 0,
    skipped: true,
    reason: 'already_completed',
  })
  expect(rebuildScreentimeSpansInTransaction).not.toHaveBeenCalled()
  expect(upsertSyncState).not.toHaveBeenCalled()
})
test('empty categories are marked without inventing spans', async () => {
  vi.mocked(getScreentimeCategories).mockResolvedValue([])
  expect(await backfillScreentimeActivities('synthetic')).toEqual({
    created: 0,
    skipped: true,
    reason: 'no_categories',
  })
  expect(rebuildScreentimeSpansInTransaction).not.toHaveBeenCalled()
  expect(upsertSyncState).toHaveBeenCalled()
})
test('empty history is marked without inventing spans', async () => {
  vi.mocked(query).mockResolvedValue({ rows: [] } as never)
  expect(await backfillScreentimeActivities('synthetic')).toEqual({
    created: 0,
    skipped: true,
    reason: 'no_records',
  })
  expect(rebuildScreentimeSpansInTransaction).not.toHaveBeenCalled()
})
test('failed reconciliation does not record completion', async () => {
  vi.mocked(rebuildScreentimeSpansInTransaction).mockRejectedValue(new Error('synthetic failure'))
  await expect(backfillScreentimeActivities('synthetic')).rejects.toThrow('synthetic failure')
  expect(upsertSyncState).not.toHaveBeenCalled()
})
test('successful history delegates to the shared reconciler and marks its transaction', async () => {
  expect(await backfillScreentimeActivities('synthetic')).toEqual({ created: 2, skipped: false })
  expect(rebuildScreentimeSpansInTransaction).toHaveBeenCalledWith(tx)
  expect(upsertSyncState).toHaveBeenCalledWith(
    tx,
    expect.objectContaining({ status: 'idle', data_type: 'screentime_backfill' }),
  )
})
