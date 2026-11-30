import { z } from 'zod'

export const androidUsageSessionSchema = z
  .object({
    package_name: z.string().min(1).max(255),
    app_label: z.string().max(255).optional(),
    start: z.iso.datetime({ offset: true }),
    end: z.iso.datetime({ offset: true }),
    end_reason: z.number().int(),
    parser_version: z.literal(1),
    retracted: z
      .boolean()
      .optional()
      .meta({
        description:
          'Retain original observation but remove its derived time when replay supplies explicit invalidation evidence',
      }),
  })
  .refine(
    (s) =>
      Date.parse(s.end) > Date.parse(s.start) && Date.parse(s.end) - Date.parse(s.start) <= 31 * 86400000,
    { message: 'Session must have positive duration of at most 31 days' },
  )
  .meta({ id: 'AndroidUsageSession' })

export const syncAndroidUsageBodySchema = z
  .object({
    device_id: z.uuid(),
    batch_id: z.uuid(),
    sessions: z.array(androidUsageSessionSchema).min(1).max(500),
  })
  .meta({ id: 'SyncAndroidUsageBody' })
export type SyncAndroidUsageBody = z.infer<typeof syncAndroidUsageBodySchema>
export const androidUsageStatusSchema = z
  .object({
    device_id: z.string(),
    sessions_total: z.number().int(),
    earliest: z.string().nullable(),
    latest: z.string().nullable(),
    last_received: z.string().nullable(),
  })
  .meta({ id: 'AndroidUsageStatus' })
export const androidUsageSyncResponseSchema = z
  .object({
    success: z.boolean(),
    batch_id: z.string().optional(),
    records_stored: z.number().int().optional(),
    error: z.string().optional(),
  })
  .meta({ id: 'AndroidUsageSyncResponse' })
export const androidUsageStatusResponseSchema = z
  .object({
    success: z.boolean(),
    devices: z.array(androidUsageStatusSchema),
  })
  .meta({ id: 'AndroidUsageStatusResponse' })
export type AndroidUsageSyncResponse = z.infer<typeof androidUsageSyncResponseSchema>
export type AndroidUsageStatusResponse = z.infer<typeof androidUsageStatusResponseSchema>
