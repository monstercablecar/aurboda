import {
  syncActivityWatchBodySchema,
  type SyncActivityWatchBody,
  type ActivityWatchSyncResponse,
  syncAndroidUsageBodySchema,
  type SyncAndroidUsageBody,
  type AndroidUsageSyncResponse,
  type AndroidUsageStatusResponse,
} from '@aurboda/api-spec'

import { processActivityWatchEvents } from '../integrations/activitywatch/sync.ts'
import { importAndroidUsage, getAndroidUsageStatus } from '../services/android-usage.ts'
import { typedRouter, type AnyMiddleware } from '../typed-router.ts'
import { validateBody } from '../validation.ts'

export const createAndroidUsageRouter = (authMiddleware: AnyMiddleware) => {
  const router = typedRouter()
  router.post<Record<string, never>, AndroidUsageSyncResponse, SyncAndroidUsageBody>(
    '/',
    authMiddleware,
    validateBody(syncAndroidUsageBodySchema),
    async (req, res) => {
      try {
        res.json(await importAndroidUsage(req.user!, req.body))
      } catch {
        res.status(500).json({ success: false, error: 'Usage import failed. Retry the same batch.' })
      }
    },
  )
  router.get<Record<string, never>, AndroidUsageStatusResponse>(
    '/status',
    authMiddleware,
    async (req, res) => {
      res.json(await getAndroidUsageStatus(req.user!))
    },
  )
  return router
}

export const createManualActivityWatchRouter = (authMiddleware: AnyMiddleware) => {
  const router = typedRouter()
  router.post<Record<string, never>, ActivityWatchSyncResponse, SyncActivityWatchBody>(
    '/',
    authMiddleware,
    validateBody(syncActivityWatchBodySchema),
    async (req, res) => {
      const result = await processActivityWatchEvents(
        req.user!,
        req.body.events,
        req.body.device_name ?? '',
        req.body.is_mobile,
        true,
      )
      res
        .status(result.status === 'success' ? 200 : 500)
        .json({ success: result.status === 'success', result })
    },
  )
  return router
}
