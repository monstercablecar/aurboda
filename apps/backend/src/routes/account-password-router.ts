import {
  type AdminResetPasswordBody,
  adminResetPasswordBodySchema,
  type BaseResponse,
  type ChangeAccountPasswordBody,
  changeAccountPasswordBodySchema,
  type PasswordStatusResponse,
  type PasswordChangeResponse,
} from '@aurboda/api-spec'

import type { FailedLogins } from '../api/rate-limit-middleware.ts'
import type { AccountPasswords } from '../services/account-passwords.ts'

import { limitBy, sendTooManyRequests } from '../api/rate-limit-middleware.ts'
import { auditInfo } from '../services/audit-log.ts'
import { createTokenBucketLimiter, tooManyFailedLoginsMessage } from '../services/rate-limit.ts'
import { type AnyMiddleware, typedRouter } from '../typed-router.ts'
import { validateBody } from '../validation.ts'

export const createAccountPasswordRouter = (
  auth: AnyMiddleware,
  admin: AnyMiddleware,
  passwords: Pick<AccountPasswords, 'resetAccountPassword' | 'changeAccountPassword'> & {
    getPasswordResetId: (username: string) => Promise<string | null>
  },
  failedLogins: FailedLogins,
  audit: typeof auditInfo = auditInfo,
) => {
  const router = typedRouter()
  router.get<Record<string, never>, PasswordStatusResponse>('/account/password', auth, async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store').json({
        success: true,
        password_change_required: (await passwords.getPasswordResetId(req.user!)) !== null,
      })
    } catch {
      res.status(503).json({
        success: false,
        error: 'Account access is temporarily unavailable.',
        password_change_required: true,
      })
    }
  })
  const resets = createTokenBucketLimiter({ capacity: 10, refill_per_second: 1 / 60 }, Date.now)
  const record = (username: string, message: string, details?: { actor: string; target: string }) => {
    void audit(username, 'auth', message, details).catch(() => console.error('Password change audit failed'))
  }

  router.post<{ username: string }, BaseResponse, AdminResetPasswordBody>(
    '/admin/users/:username/password',
    auth,
    admin,
    limitBy(resets, (req) => req.user),
    validateBody(adminResetPasswordBodySchema),
    async (req, res) => {
      if (req.body.confirm_username !== req.params.username) {
        res.status(400).json({ error: 'The username confirmation does not match.', success: false })
        return
      }
      try {
        const result = await passwords.resetAccountPassword(
          req.user!,
          req.params.username,
          req.body.new_password,
        )
        if (!result.ok) {
          res.status(result.status).json({ error: result.error, success: false })
          return
        }
        failedLogins.clear(req.params.username)
        const details = { actor: req.user!, target: req.params.username }
        record(req.params.username, 'Password reset by administrator', details)
        record(req.user!, 'Administrator password reset completed', details)
        res.set('Cache-Control', 'no-store').json({ success: true })
      } catch {
        res.status(503).json({ error: 'Password change unavailable. Please retry.', success: false })
      }
    },
  )

  router.put<Record<string, never>, PasswordChangeResponse, ChangeAccountPasswordBody>(
    '/account/password',
    auth,
    validateBody(changeAccountPasswordBodySchema),
    async (req, res) => {
      const attempt = failedLogins.begin(req, req.user!)
      if (!attempt.allowed) {
        sendTooManyRequests(
          res,
          attempt.retry_after_seconds,
          tooManyFailedLoginsMessage(attempt.retry_after_seconds),
        )
        return
      }
      try {
        const result = await passwords.changeAccountPassword(
          req.user!,
          req.body.current_password,
          req.body.new_password,
          req.passwordResetId,
        )
        if (!result.ok) {
          if (result.status !== 401) attempt.inconclusive()
          res.status(result.status).json({ error: result.error, success: false })
          return
        }
        attempt.succeeded()
        record(req.user!, 'Password changed using current password')
        res
          .set('Cache-Control', 'no-store')
          .json({ success: true, sign_in_required: result.sign_in_required ?? false })
      } catch {
        attempt.inconclusive()
        res.status(503).json({ error: 'Password change unavailable. Please retry.', success: false })
      }
    },
  )
  return router
}
