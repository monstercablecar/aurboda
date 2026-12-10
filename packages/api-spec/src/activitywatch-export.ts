import { z } from 'zod'

import { activityWatchEventSchema, type SyncActivityWatchBody } from './schemas/sync.ts'

const eventSchema = z.object({
  id: z
    .union([z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), z.string().min(1).max(100)])
    .optional(),
  timestamp: z.iso.datetime({ offset: true }),
  duration: z.number().min(0).max(315576000),
  data: z.record(z.string(), z.unknown()),
})
const bucketSchema = z.object({
  id: z.string().min(1).max(255).optional(),
  type: z.string().optional(),
  hostname: z.string().min(1).max(100),
  created: z.string().max(100).nullish(),
  events: z.array(eventSchema),
})
const exportSchema = z.object({ buckets: z.record(z.string(), bucketSchema) })

export const parseActivityWatchExport = (
  input: unknown,
): { batches: SyncActivityWatchBody[]; skippedBuckets: number; eventCount: number } => {
  const parsed = exportSchema.safeParse(input)
  if (!parsed.success) {
    throw new Error(
      'Choose an ActivityWatch JSON bucket export containing buckets, hostnames and events. CSV and settings exports are not supported.',
    )
  }
  const batches: SyncActivityWatchBody[] = []
  let skippedBuckets = 0
  let eventCount = 0
  for (const [key, bucket] of Object.entries(parsed.data.buckets)) {
    const id = bucket.id ?? key
    if (
      (bucket.type !== undefined && bucket.type !== 'currentwindow') ||
      !(
        bucket.type === 'currentwindow' ||
        id.startsWith('aw-watcher-window') ||
        id.startsWith('aw-android-appevents') ||
        (bucket.type === undefined &&
          id.startsWith('aw-watcher-android') &&
          !/(?:^|[-_])(web|media|unlock|afk)(?:$|[-_])/.test(id))
      )
    ) {
      skippedBuckets++
      continue
    }
    if (bucket.hostname === 'unknown') {
      throw new Error(
        'The export has an unknown device hostname. Use an export with its original device identity.',
      )
    }
    const events = bucket.events.map((event) =>
      activityWatchEventSchema.parse({
        app: event.data.app,
        timestamp: event.timestamp,
        duration: event.duration,
        bucket_id: id,
        source_event_id: event.id === undefined ? undefined : String(event.id),
        source_instance: bucket.created ?? '',
        source_data: event.data,
        title: typeof event.data.title === 'string' ? event.data.title : undefined,
        category: typeof event.data.category === 'string' ? event.data.category : undefined,
      }),
    )
    eventCount += events.length
    for (let offset = 0; offset < events.length; offset += 500) {
      batches.push({
        device_name: bucket.hostname,
        is_mobile: !id.startsWith('aw-watcher-window'),
        events: events.slice(offset, offset + 500),
      })
    }
  }
  if (!eventCount) throw new Error('This export contains no supported app-usage events.')
  return { batches, skippedBuckets, eventCount }
}
