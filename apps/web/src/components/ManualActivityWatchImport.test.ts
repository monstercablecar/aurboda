import { parseActivityWatchExport } from '@aurboda/api-spec'
import { describe, expect, it } from 'vitest'
const bucket = (count = 1) => ({
  id: 'aw-watcher-android-test',
  type: 'currentwindow',
  hostname: 'test-phone',
  created: '2026-01-01T00:00:00Z',
  events: Array.from({ length: count }, (_, id) => ({
    id,
    timestamp: '2026-01-02T01:02:03.123+02:00',
    duration: 1.25,
    data: { app: 'Example', package: 'test.app', categories: ['Work'] },
  })),
})
describe('ActivityWatch JSON export compatibility', () => {
  it('preserves source identities, original precision and original data', () => {
    const result = parseActivityWatchExport({ buckets: { test: bucket() } })
    expect(result.batches[0].events[0]).toMatchObject({
      source_event_id: '0',
      source_instance: '2026-01-01T00:00:00Z',
      timestamp: '2026-01-02T01:02:03.123+02:00',
      duration: 1.25,
      source_data: { categories: ['Work'], package: 'test.app' },
    })
    expect(result.batches[0].device_name).toBe('test-phone')
  })
  it('batches large exports and produces identical identities on replay', () => {
    const input = { buckets: { test: bucket(1001) } }
    const result = parseActivityWatchExport(input)
    expect(result.batches.map((b) => b.events.length)).toEqual([500, 500, 1])
    expect(parseActivityWatchExport(input)).toEqual(result)
  })
  it('ignores unsupported buckets and rejects incomplete exports instead of inventing a device', () => {
    expect(() => parseActivityWatchExport({ buckets: { test: { ...bucket(), hostname: '' } } })).toThrow()
    expect(() => parseActivityWatchExport({ events: bucket().events })).toThrow()
    expect(
      parseActivityWatchExport({
        buckets: { test: bucket(), afk: { ...bucket(), id: 'aw-watcher-afk', type: 'afkstatus' } },
      }).skippedBuckets,
    ).toBe(1)
  })
})
