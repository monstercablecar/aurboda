import type {
  CreateFeedbackBody,
  FeedbackAttachment,
  FeedbackListQuery,
  FeedbackListResponse,
  FeedbackSubmission,
  UpdateFeedbackBody,
} from '@aurboda/api-spec'

import { randomUUID } from 'node:crypto'
import sharp from 'sharp'

import type { Queryable } from '../db/pool.ts'
import type { CentralDb } from './central-db.ts'

import { httpError } from '../http-error.ts'

export const FEEDBACK_MAX_FILE_BYTES = 3 * 1024 * 1024
const MAX_STORAGE_BYTES = 256 * 1024 * 1024
const PAGE_SIZE = 25
export interface FeedbackImage {
  buffer: Buffer
}
interface Row extends Omit<FeedbackSubmission, 'created_at' | 'updated_at' | 'attachments'> {
  created_at: Date
  updated_at: Date
}
const attachmentMetadata = async (tx: Queryable, id: string): Promise<FeedbackAttachment[]> =>
  (
    await tx.query<FeedbackAttachment>(
      `SELECT id, filename, 'image/webp' AS mime_type, octet_length(content) AS size FROM feedback_attachments WHERE submission_id=$1 ORDER BY filename`,
      [id],
    )
  ).rows
const serialize = async (tx: Queryable, row: Row): Promise<FeedbackSubmission> => ({
  ...row,
  created_at: row.created_at.toISOString(),
  updated_at: row.updated_at.toISOString(),
  attachments: await attachmentMetadata(tx, row.id),
})

let processing = 0
export const sanitizeFeedbackImages = async (files: FeedbackImage[]): Promise<Buffer[]> => {
  if (files.length > 3) throw httpError(400, 'Attach up to three screenshots.')
  if (processing >= 2) throw httpError(429, 'Screenshot processing is busy. Please retry shortly.')
  processing++
  try {
    const images: Buffer[] = []
    for (const file of files) {
      if (file.buffer.length > FEEDBACK_MAX_FILE_BYTES) {
        throw httpError(413, 'Each screenshot must be 3 MB or smaller.')
      }
      try {
        const image = sharp(file.buffer, {
          limitInputPixels: 16000000,
          failOn: 'warning',
          animated: true,
        }).timeout({ seconds: 10 })
        const metadata = await image.metadata()
        if (!['png', 'jpeg', 'webp'].includes(metadata.format ?? '') || (metadata.pages ?? 1) !== 1) {
          throw new Error('format')
        }
        const bytes = await image.rotate().webp({ quality: 90 }).toBuffer()
        if (bytes.length > FEEDBACK_MAX_FILE_BYTES) throw new Error('output size')
        images.push(bytes)
      } catch {
        throw httpError(400, 'Use a valid, still PNG, JPEG or WebP screenshot, up to 16 megapixels and 3 MB.')
      }
    }
    return images
  } finally {
    processing--
  }
}

export const createFeedbackService = (
  db: Pick<CentralDb, 'feedbackClient' | 'feedbackTransaction' | 'isAdmin'>,
) => {
  const requireAdmin = async (user: string) => {
    if (!user || !(await db.isAdmin(user))) throw httpError(403, 'Administrator access required.')
  }
  const find = async (tx: Queryable, id: string) => {
    const row = (await tx.query<Row>('SELECT * FROM feedback_submissions WHERE id=$1', [id])).rows[0]
    if (!row) throw httpError(404, 'Feedback not found.')
    return serialize(tx, row)
  }
  return {
    requireAdmin,
    submit: async (user: string, body: CreateFeedbackBody, files: FeedbackImage[]) => {
      if (!user) throw httpError(401, 'Sign in to send feedback.')
      const images = await sanitizeFeedbackImages(files)
      return db.feedbackTransaction(async (tx) => {
        // All accounts share the quota; lock order also serializes idempotent retries.
        await tx.query('SELECT pg_advisory_xact_lock(71068422)')
        const existing = (await tx.query<Row>('SELECT * FROM feedback_submissions WHERE id=$1', [body.id]))
          .rows[0]
        if (existing) {
          if (existing.submitted_by !== user) throw httpError(409, 'Please start a new feedback submission.')
          const stored = (
            await tx.query<{ content: Buffer }>(
              'SELECT content FROM feedback_attachments WHERE submission_id=$1 ORDER BY filename',
              [body.id],
            )
          ).rows
          if (
            existing.category !== body.category ||
            existing.title !== body.title ||
            existing.message !== body.message ||
            stored.length !== images.length ||
            stored.some((image, index) => !image.content.equals(images[index]))
          ) {
            throw httpError(
              409,
              'Your earlier feedback was received. Choose Start over to send a new submission.',
            )
          }
          return body.id
        }
        const count = (
          await tx.query<{ count: number }>(
            "SELECT count(*)::int AS count FROM feedback_submissions WHERE submitted_by=$1 AND created_at > now() - interval '24 hours'",
            [user],
          )
        ).rows[0].count
        if (count >= 10) {
          throw httpError(429, 'You have sent ten submissions today. Please try again tomorrow.')
        }
        const used = (
          await tx.query<{ bytes: string; count: number }>(
            `SELECT (SELECT coalesce(sum(octet_length(content)),0) FROM feedback_attachments)::text AS bytes, count(*)::int AS count FROM feedback_submissions`,
          )
        ).rows[0]
        if (
          used.count >= 10000 ||
          Number(used.bytes) + images.reduce((sum, image) => sum + image.length, 0) > MAX_STORAGE_BYTES
        ) {
          throw httpError(507, 'Feedback storage is full. Please contact an administrator.')
        }
        await tx.query(
          'INSERT INTO feedback_submissions(id,category,title,message,submitted_by) VALUES($1,$2,$3,$4,$5)',
          [body.id, body.category, body.title, body.message, user],
        )
        for (const [index, image] of images.entries()) {
          await tx.query(
            'INSERT INTO feedback_attachments(id,submission_id,filename,content) VALUES($1,$2,$3,$4)',
            [randomUUID(), body.id, `screenshot-${index + 1}.webp`, image],
          )
        }
        return body.id
      })
    },
    list: async (user: string, query: FeedbackListQuery): Promise<FeedbackListResponse> => {
      await requireAdmin(user)
      const tx = await db.feedbackClient()
      const rows = (
        await tx.query<Row>(
          `SELECT * FROM feedback_submissions WHERE ($1::text IS NULL OR category=$1) AND ($2::text IS NULL OR status=$2)
        AND ($3::uuid IS NULL OR (created_at,id) < (SELECT created_at,id FROM feedback_submissions WHERE id=$3)) ORDER BY created_at DESC,id DESC LIMIT $4`,
          [query.category ?? null, query.status ?? null, query.before ?? null, PAGE_SIZE + 1],
        )
      ).rows
      const page = rows.slice(0, PAGE_SIZE)
      return {
        success: true,
        items: await Promise.all(page.map((row) => serialize(tx, row))),
        next_cursor: rows.length > PAGE_SIZE ? page[page.length - 1].id : null,
      }
    },
    update: async (user: string, id: string, body: UpdateFeedbackBody) => {
      await requireAdmin(user)
      const tx = await db.feedbackClient()
      await tx.query('UPDATE feedback_submissions SET status=$2,updated_at=clock_timestamp() WHERE id=$1', [
        id,
        body.status,
      ])
      return find(tx, id)
    },
    image: async (user: string, id: string) => {
      await requireAdmin(user)
      const tx = await db.feedbackClient()
      const image = (
        await tx.query<{ content: Buffer; filename: string }>(
          'SELECT content,filename FROM feedback_attachments WHERE id=$1',
          [id],
        )
      ).rows[0]
      if (!image) throw httpError(404, 'Screenshot not found.')
      return image
    },
    exportAll: async (user: string, write: (chunk: string) => Promise<void>) => {
      await requireAdmin(user)
      await db.feedbackTransaction(async (tx) => {
        await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
        await tx.query('SELECT count(*) FROM feedback_submissions')
        await write(
          JSON.stringify({
            format: 'aurboda-feedback',
            version: 1,
            exported_at: new Date().toISOString(),
          }).slice(0, -1) + ',"submissions":[',
        )
        let after: string | null = null
        let first = true
        for (;;) {
          await requireAdmin(user)
          const rows: Row[] = (
            await tx.query<Row>(
              'SELECT * FROM feedback_submissions WHERE ($1::uuid IS NULL OR id>$1) ORDER BY id LIMIT 25',
              [after],
            )
          ).rows
          if (!rows.length) break
          for (const row of rows) {
            const item = await serialize(tx, row)
            const attachments = (
              await tx.query<{ id: string; content: Buffer }>(
                'SELECT id,content FROM feedback_attachments WHERE submission_id=$1',
                [row.id],
              )
            ).rows
            await write(
              (first ? '' : ',') +
                JSON.stringify({
                  ...item,
                  attachments: item.attachments.map((image) => ({
                    ...image,
                    data_base64: attachments.find((a) => a.id === image.id)!.content.toString('base64'),
                  })),
                }),
            )
            first = false
          }
          after = rows[rows.length - 1].id
        }
        await requireAdmin(user)
        await write(']}')
      })
    },
  }
}
