import * as spec from '@aurboda/api-spec'
import multer from 'multer'
import { once } from 'node:events'

import type { CentralDb } from '../services/central-db.ts'

import { httpError } from '../http-error.ts'
import { createFeedbackService, FEEDBACK_MAX_FILE_BYTES } from '../services/feedback.ts'
import { createTokenBucketLimiter } from '../services/rate-limit.ts'
import { typedRouter, type AnyMiddleware } from '../typed-router.ts'
import { validateBody, validateQuery } from '../validation.ts'

export const createFeedbackRouter = (auth: AnyMiddleware, db: CentralDb) => {
  const router = typedRouter()
  const service = createFeedbackService(db)
  const limiter = createTokenBucketLimiter({ capacity: 10, refill_per_second: 1 / 60 }, Date.now)
  let receiving = 0
  const exporting = new Set<string>()
  const privateResponse: AnyMiddleware = (_req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' })
    next()
  }
  router.use(privateResponse)
  const admin: AnyMiddleware = async (req, _res, next) => {
    try {
      await service.requireAdmin(req.user ?? '')
      next()
    } catch (error) {
      next(error)
    }
  }
  const reserve: AnyMiddleware = (req, res, next) => {
    if (!limiter.take(req.user ?? '').allowed) {
      return next(httpError(429, 'Please wait a minute before trying again.'))
    }
    if (receiving >= 4) return next(httpError(429, 'Feedback uploads are busy. Please retry shortly.'))
    receiving++
    let released = false
    const release = () => {
      if (!released) {
        receiving--
        released = true
        clearTimeout(timer)
      }
    }
    const timer = setTimeout(() => {
      req.destroy()
      release()
    }, 60000)
    timer.unref()
    res.once('close', release)
    res.once('finish', release)
    next()
  }
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: FEEDBACK_MAX_FILE_BYTES,
      files: 3,
      fields: 4,
      parts: 7,
      fieldSize: 40000,
      fieldNameSize: 32,
    },
  }).array('screenshots', 3)
  const receive: AnyMiddleware = (req, res, next) =>
    upload(req, res, (error) =>
      next(
        error
          ? httpError(
              error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE' ? 413 : 400,
              'Attach up to three PNG, JPEG or WebP screenshots, 3 MB each.',
            )
          : undefined,
      ),
    )
  router.post<Record<string, never>, spec.FeedbackReceipt, spec.CreateFeedbackBody>(
    '/',
    auth,
    reserve,
    receive,
    validateBody(spec.createFeedbackBodySchema),
    async (req, res) => {
      const files = Array.isArray(req.files) ? req.files : []
      res.status(201).json({ success: true, id: await service.submit(req.user ?? '', req.body, files) })
    },
  )
  router.get<Record<string, never>, spec.FeedbackListResponse, unknown, spec.FeedbackListQuery>(
    '/',
    auth,
    admin,
    validateQuery(spec.feedbackListQuerySchema),
    async (req, res) => {
      res.json(await service.list(req.user ?? '', req.query))
    },
  )
  router.patch<{ id: string }, spec.FeedbackResponse, spec.UpdateFeedbackBody>(
    '/:id',
    auth,
    admin,
    validateBody(spec.updateFeedbackBodySchema),
    async (req, res) => {
      if (!spec.feedbackReceiptSchema.shape.id.safeParse(req.params.id).success) {
        throw httpError(400, 'Invalid feedback identifier.')
      }
      res.json({ success: true, data: await service.update(req.user ?? '', req.params.id, req.body) })
    },
  )
  router.get<{ id: string }, spec.BaseResponse>('/screenshots/:id', auth, admin, async (req, res) => {
    if (!spec.feedbackReceiptSchema.shape.id.safeParse(req.params.id).success) {
      throw httpError(400, 'Invalid screenshot identifier.')
    }
    const image = await service.image(req.user ?? '', req.params.id)
    res.set({
      'Content-Type': 'image/webp',
      'Content-Disposition': `inline; filename="${image.filename}"`,
      'Content-Security-Policy': "sandbox; default-src 'none'",
    })
    res.end(image.content)
  })
  router.get<Record<string, never>, spec.BaseResponse>('/export', auth, admin, async (req, res) => {
    const user = req.user ?? ''
    if (exporting.has(user) || exporting.size >= 2) {
      throw httpError(429, 'A feedback export is already running. Please retry shortly.')
    }
    exporting.add(user)
    const canceled = new AbortController()
    const onClose = () => canceled.abort()
    res.once('close', onClose)
    res.set({
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="aurboda-feedback-${new Date().toISOString().slice(0, 10)}.json"`,
    })
    try {
      await service.exportAll(req.user ?? '', async (chunk) => {
        if (res.destroyed) throw new Error('Export canceled')
        if (!res.write(chunk)) {
          await once(res, 'drain', { signal: AbortSignal.any([canceled.signal, AbortSignal.timeout(30000)]) })
        }
      })
      res.end()
    } catch (error) {
      if (res.headersSent) res.destroy()
      else throw error
    } finally {
      exporting.delete(user)
      res.off('close', onClose)
    }
  })
  return router
}
