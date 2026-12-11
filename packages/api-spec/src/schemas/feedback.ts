import { z } from 'zod'

export const feedbackCategorySchema = z
  .enum(['bug', 'feature', 'general'])
  .meta({ id: 'FeedbackCategory', description: 'Feedback kind' })
export const feedbackStatusSchema = z
  .enum(['new', 'reviewing', 'resolved'])
  .meta({ id: 'FeedbackStatus', description: 'Feedback review status' })
export const createFeedbackBodySchema = z
  .object({
    id: z.string().uuid(),
    category: feedbackCategorySchema,
    title: z.string().trim().min(1).max(160),
    message: z.string().trim().min(1).max(10000),
  })
  .strict()
  .meta({ id: 'CreateFeedbackBody', description: 'Feedback submitted with optional multipart screenshots' })
export const feedbackAttachmentSchema = z
  .object({
    id: z.string().uuid(),
    filename: z.string(),
    mime_type: z.literal('image/webp'),
    size: z.number(),
  })
  .meta({ id: 'FeedbackAttachment', description: 'Private sanitized screenshot metadata' })
export const feedbackSubmissionSchema = createFeedbackBodySchema
  .extend({
    submitted_by: z.string(),
    status: feedbackStatusSchema,
    created_at: z.string(),
    updated_at: z.string(),
    attachments: z.array(feedbackAttachmentSchema),
  })
  .meta({ id: 'FeedbackSubmission', description: 'Instance feedback, visible only to administrators' })
export const feedbackListQuerySchema = z
  .object({
    category: feedbackCategorySchema.optional(),
    status: feedbackStatusSchema.optional(),
    before: z.string().uuid().optional(),
  })
  .strict()
  .meta({ id: 'FeedbackListQuery', description: 'Feedback inbox filters and cursor' })
export const updateFeedbackBodySchema = z
  .object({ status: feedbackStatusSchema })
  .strict()
  .meta({ id: 'UpdateFeedbackBody', description: 'Review feedback' })
export const feedbackReceiptSchema = z
  .object({ success: z.literal(true), id: z.string().uuid() })
  .meta({ id: 'FeedbackReceipt', description: 'Feedback submission receipt' })
export const feedbackListResponseSchema = z
  .object({
    success: z.literal(true),
    items: z.array(feedbackSubmissionSchema),
    next_cursor: z.string().uuid().nullable(),
  })
  .meta({ id: 'FeedbackListResponse', description: 'Feedback inbox page' })
export const feedbackResponseSchema = z
  .object({ success: z.literal(true), data: feedbackSubmissionSchema })
  .meta({ id: 'FeedbackResponse', description: 'Feedback review result' })
export type CreateFeedbackBody = z.infer<typeof createFeedbackBodySchema>
export type FeedbackSubmission = z.infer<typeof feedbackSubmissionSchema>
export type FeedbackAttachment = z.infer<typeof feedbackAttachmentSchema>
export type FeedbackListQuery = z.infer<typeof feedbackListQuerySchema>
export type FeedbackListResponse = z.infer<typeof feedbackListResponseSchema>
export type FeedbackResponse = z.infer<typeof feedbackResponseSchema>
export type FeedbackReceipt = z.infer<typeof feedbackReceiptSchema>
export type UpdateFeedbackBody = z.infer<typeof updateFeedbackBodySchema>
