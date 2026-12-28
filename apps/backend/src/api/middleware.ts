import type { Request, RequestHandler } from 'express'

import { type AccountReadOnlyResponse, isAllowedWhenReadOnly } from '@aurboda/api-spec'

import type { AccountGate } from '../services/account-gate.ts'
import type { CentralDb } from '../services/central-db.ts'
import type { AnyMiddleware } from '../typed-router.ts'

import { authenticate, authenticateSession, type Auth } from '../auth.ts'
import { migrateSchemaIfNeeded } from '../db/index.ts'
import { httpError } from '../http-error.ts'
import { safeRefusal } from '../services/account-gate.ts'
import { auditError, auditInfo, auditWarn } from '../services/audit-log.ts'
import { backfillMealFoodItemNames } from '../services/backfill-meal-food-item-names.ts'
import { backfillScreentimeActivities } from '../services/backfill-screentime-activities.ts'
import { reconcileExportedSharedFoodItems } from '../services/exported-shared-food.ts'
import { isFeedbackPath } from '../services/feedback-privacy.ts'
import {
  isPasswordChangeRequest,
  passwordSessionRefusal,
  PASSWORD_CHANGE_REQUIRED,
} from '../services/password-change-gate.ts'
import { redactGarminLoginAudit } from '../services/redact-garmin-login-audit.ts'
import { retypeLegacyScreentime } from '../services/retype-legacy-screentime.ts'
import { sourceForUpload, type UploadSource } from '../services/upload-keys.ts'
import { summarizeAuditBody, auditOperation } from './audit-body.ts'

/**
 * Log level is based on response status: 4xx → warn, 5xx → error, otherwise → info.
 * Retains only fixed body type/count metadata, including for error responses.
 */
export const createAuditLogMiddleware =
  (auth: Auth, isDeletedUser: (user: string) => boolean = () => false): RequestHandler =>
  async (req, res, next) => {
    if (isFeedbackPath(req.path)) return next()
    if (req.method !== 'GET' && req.method !== 'OPTIONS' && req.method !== 'HEAD') {
      const user = await (async () => {
        try {
          const authHeader = req.headers.authorization
          if (typeof authHeader === 'string') {
            return await authenticate(auth, authHeader.slice('bearer '.length))
          }
        } catch {}
        return undefined
      })()

      if (user) {
        const sanitizedBody = summarizeAuditBody(req.body)

        // Capture response body for error logging by intercepting res.json()
        let responseBody: unknown
        const originalJson = res.json.bind(res)
        res.json = (body: unknown) => {
          responseBody = body
          return originalJson(body)
        }

        res.on('finish', () => {
          if (isDeletedUser(user)) return
          const operation = auditOperation(req.method, req.route?.path)
          if (res.statusCode >= 500) {
            auditError(user, 'data', operation, {
              ...sanitizedBody,
              status: res.statusCode,
              response: summarizeAuditBody(responseBody),
            })
          } else if (res.statusCode >= 400) {
            auditWarn(user, 'data', operation, {
              ...sanitizedBody,
              status: res.statusCode,
              response: summarizeAuditBody(responseBody),
            })
          } else {
            auditInfo(user, 'data', operation, sanitizedBody)
          }
        })
      }
    }
    next()
  }

/**
 * Auth middleware: extracts Bearer token, sets `req.user`, and checks the
 * user's schema once per user per server lifetime. The check is gated by the
 * schema fingerprint, so it is normally a single `SELECT` and only actually
 * sweeps when this build's DDL differs from what the database records — and
 * after a deploy the background sweep in `api.ts` has usually done that
 * already. The first request still awaits it, so no request runs against
 * stale schema; subsequent requests wait if it is still in flight. Failures reject
 * waiting requests with 503 and evict the check so a later request can retry.
 * Shared food reconciliation runs in the background independently of the schema
 * fingerprint, followed by food-name upkeep and one-shot backfills gated via sync_state.
 *
 * With an account gate, a write by a read-only account (its plan expired past the
 * grace period) is answered 402 unless `isAllowedWhenReadOnly` lets it through.
 */
export const createAuthMiddleware = (
  auth: Auth,
  unauthorized: Error,
  getPasswordResetId: (username: string) => Promise<string | null>,
  /** A deleted user's token still decodes (it is stateless), so it is refused here. */
  isDeletedUser: (user: string) => boolean = () => false,
  accountGate?: AccountGate,
  uploadIdentity?: (token: string, source: UploadSource) => Promise<string | null>,
): AnyMiddleware => {
  const migratedUsers = new Map<string, Promise<void>>()

  return async (req, res, next) => {
    try {
      if (typeof req.headers.authorization === 'string') {
        const token = req.headers.authorization.slice('bearer '.length)
        const session = await requestSession(auth, req, token, uploadIdentity)
        if (!session) return next(unauthorized)
        const user = session.username
        if (isDeletedUser(user)) return next(unauthorized)
        req.user = user
        let resetId: string | null
        try {
          resetId = await getPasswordResetId(user)
        } catch {
          return next(httpError(503, 'Account access is temporarily unavailable. Please retry.'))
        }
        const passwordRequest = isPasswordChangeRequest(req.method, req.baseUrl + req.path)
        const passwordRefusal = passwordSessionRefusal(session, resetId, req.method, req.baseUrl + req.path)
        if (passwordRefusal === 'invalid') return next(unauthorized)
        if (passwordRefusal === 'required') {
          res.status(403).set('Cache-Control', 'no-store').json(PASSWORD_CHANGE_REQUIRED)
          return
        }
        if (session.purpose === 'password_change') req.passwordResetId = session.reset_id
        if (passwordRequest) return next()

        try {
          if (!migratedUsers.has(user)) {
            const migrationPromise = migrateSchemaIfNeeded(user)
              .then(() => {
                void (async () => {
                  await reconcileExportedSharedFoodItems(user)
                    .then(() => backfillMealFoodItemNames(user))
                    .catch((err) => console.error(`⚠️ Food item reference upkeep failed for ${user}:`, err))
                  await backfillScreentimeActivities(user).catch((err) =>
                    console.error(`⚠️ Screentime backfill failed for ${user}:`, err),
                  )
                  await retypeLegacyScreentime(user).catch((err) =>
                    console.error(`⚠️ Legacy screentime retype failed for ${user}:`, err),
                  )
                  await redactGarminLoginAudit(user).catch((err) =>
                    console.error(`⚠️ Garmin login audit redaction failed for ${user}:`, err),
                  )
                })()
              })
              .catch(() => {
                migratedUsers.delete(user)
                throw httpError(503, 'Account schema is temporarily unavailable. Please retry.')
              })
            migratedUsers.set(user, migrationPromise)
            await migrationPromise
          } else {
            await migratedUsers.get(user)
          }
        } catch {
          return next(httpError(503, 'Account schema is temporarily unavailable. Please retry.'))
        }

        if (accountGate && !isAllowedWhenReadOnly(req.method, req.baseUrl + req.path)) {
          const refusal = await safeRefusal(accountGate, user)
          if (refusal) {
            const body: AccountReadOnlyResponse = { ...refusal, success: false }
            res.status(402).json(body)
            return
          }
        }

        return next()
      }
    } catch {
      return next(unauthorized)
    }
    return next(unauthorized)
  }
}

/** Admin authorization middleware: requires `req.user` set and admin status in central DB. */
export const createAdminMiddleware =
  (centralDb: CentralDb, unauthorized: Error, forbidden: Error): RequestHandler =>
  async (req, _res, next) => {
    if (!req.user) {
      return next(unauthorized)
    }
    const isAdmin = await centralDb.isAdmin(req.user)
    if (!isAdmin) {
      return next(forbidden)
    }
    next()
  }

async function requestSession(
  auth: Auth,
  req: Request,
  token: string,
  resolve?: (token: string, source: UploadSource) => Promise<string | null>,
) {
  if (!token.startsWith('aur_pat_')) return authenticateSession(auth, token)
  const source = sourceForUpload(req.method, req.baseUrl + req.path)
  if (!source || !resolve || !/^Bearer /i.test(req.headers.authorization ?? '')) return null
  const username = await resolve(token, source)
  return username ? { purpose: 'session' as const, username } : null
}
