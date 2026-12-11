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
  it('imports Android export-all with browser, media and unlock buckets alongside app usage', () => {
    const input = {
      buckets: {
        'aw-watcher-android-web': {
          ...bucket(),
          id: 'aw-watcher-android-web',
          type: 'web.tab.current',
          events: [
            {
              id: 1,
              timestamp: '2026-01-02T01:02:03.123456789Z',
              duration: 1,
              data: { browser: 'test.browser', url: 'https://example.test' },
            },
          ],
        },
        'aw-watcher-android': { ...bucket(), id: 'aw-watcher-android' },
        'aw-watcher-android-media': { ...bucket(), id: 'aw-watcher-android-media', type: 'media.playback' },
        'aw-watcher-android-unlock': {
          ...bucket(),
          id: 'aw-watcher-android-unlock',
          type: 'os.lockscreen.unlocks',
          events: [],
        },
      },
    }
    const result = parseActivityWatchExport(input)
    expect(result.eventCount).toBe(1)
    expect(result.skippedBuckets).toBe(3)
    expect(result.batches[0].events[0].bucket_id).toBe('aw-watcher-android')
  })
  it('accepts Rust exports with null optional creation times', () => {
    const result = parseActivityWatchExport({ buckets: { test: { ...bucket(), created: null } } })
    expect(result.batches[0].events[0].source_instance).toBe('')
  })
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
