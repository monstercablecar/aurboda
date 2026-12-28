/**
 * Receives push notifications from Oura when user data changes, then triggers a debounced sync for the
 * affected user and data type. Every event must carry Oura's signature headers; the verification token
 * only answers the subscription challenge.
 */

import { Router } from 'express'

import type { OuraDataType } from './sync.ts'

import { auditError, auditInfo } from '../../services/audit-log.ts'
import { OURA_DATA_TYPES, ouraWebhookDataTypeMap, type OuraWebhookDataType } from './webhook-api.ts'
import { checkOuraSignature, rawBodyOf } from './webhook-signature.ts'

const DEBOUNCE_MS = 5000
/** The longest a stream of events may put a sync off. */
const MAX_WAIT_MS = 60_000

export interface OuraWebhookRouterDeps {
  /** The token the subscriptions were made with; empty when none is configured, and then a verification request is not checked. */
  verificationToken: string
  /** The Oura app's client secret, which signs every event; null when Oura is not configured. */
  getClientSecret: () => Promise<string | null>
  now?: () => number
  getUsernameByOuraUserId: (ouraUserId: string) => Promise<string | null>
  syncOuraDataTypeForUser: (username: string, dataType: OuraDataType) => Promise<void>
}

export type OuraWebhookRouter = Router & { clearPendingWebhookSyncs: () => void }

const isOuraWebhookDataType = (value: string): value is OuraWebhookDataType =>
  (OURA_DATA_TYPES as readonly string[]).includes(value)

export const createOuraWebhookRouter = (deps: OuraWebhookRouterDeps): OuraWebhookRouter => {
  const router = Router() as OuraWebhookRouter
  const pendingSyncs = new Map<string, { timeout: NodeJS.Timeout; firstAt: number }>()

  const scheduleDebouncedSync = (username: string, dataType: OuraDataType): void => {
    const key = `${username}:${dataType}`

    const existing = pendingSyncs.get(key)
    if (existing) clearTimeout(existing.timeout)
    const at = Date.now()
    const firstAt = existing?.firstAt ?? at

    const timeout = setTimeout(
      () => {
        pendingSyncs.delete(key)
        deps.syncOuraDataTypeForUser(username, dataType).catch((error) => {
          auditError(username, 'sync', `Webhook-triggered Oura sync failed for ${dataType}`, {
            error: String(error),
          })
        })
      },
      Math.min(DEBOUNCE_MS, firstAt + MAX_WAIT_MS - at),
    )

    pendingSyncs.set(key, { firstAt, timeout })
  }

  router.clearPendingWebhookSyncs = (): void => {
    for (const { timeout } of pendingSyncs.values()) {
      clearTimeout(timeout)
    }
    pendingSyncs.clear()
  }

  router.get('/', (req, res) => {
    if (typeof req.query.challenge !== 'string' || !req.query.challenge) {
      res.status(400).json({ error: 'Missing challenge', success: false })
      return
    }
    const { challenge, verification_token } = req.query
    if (deps.verificationToken && verification_token !== deps.verificationToken) {
      res.status(401).json({ error: 'Invalid verification token', success: false })
      return
    }
    res.json({ challenge })
  })

  router.post('/', async (req, res) => {
    if (!req.body || !['data_type', 'event_type', 'user_id'].every((k) => typeof req.body[k] === 'string')) {
      res.status(400).json({ error: 'Invalid event', success: false })
      return
    }
    const { data_type, event_type, user_id } = req.body
    const signature = req.get('x-oura-signature')
    const timestamp = req.get('x-oura-timestamp')
    if (!signature || !timestamp) {
      res.status(401).json({ error: 'Missing signature', success: false })
      return
    }
    const check = checkOuraSignature({
      clientSecret: (await deps.getClientSecret()) ?? '',
      nowMs: (deps.now ?? Date.now)(),
      rawBody: rawBodyOf(req),
      signature,
      timestamp,
    })
    if (check !== 'valid') {
      const error = check === 'stale' ? 'Signature timestamp too old' : 'Invalid signature'
      res.status(401).json({ error, success: false })
      return
    }

    if (!isOuraWebhookDataType(data_type)) {
      res.json({ status: 'ok' })
      return
    }
    const ourDataType = ouraWebhookDataTypeMap[data_type]

    const username = await deps.getUsernameByOuraUserId(user_id)
    if (!username) {
      res.json({ status: 'ok' })
      return
    }

    auditInfo(username, 'sync', `Oura webhook: ${event_type} ${data_type}, scheduling sync`)
    scheduleDebouncedSync(username, ourDataType)
    res.json({ status: 'ok' })
  })

  return router
}
