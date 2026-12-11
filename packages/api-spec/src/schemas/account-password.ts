import { z } from 'zod'

import { accountPasswordSchema } from './admin.ts'
import { baseResponseSchema } from './common.ts'

export const passwordStatusResponseSchema = baseResponseSchema
  .extend({ password_change_required: z.boolean() })
  .meta({ id: 'PasswordStatusResponse' })
export type PasswordStatusResponse = z.infer<typeof passwordStatusResponseSchema>
export const passwordChangeResponseSchema = baseResponseSchema
  .extend({ sign_in_required: z.boolean().optional() })
  .meta({ id: 'PasswordChangeResponse' })
export type PasswordChangeResponse = z.infer<typeof passwordChangeResponseSchema>
export const passwordChangeRequiredResponseSchema = baseResponseSchema
  .extend({ code: z.literal('password_change_required'), password_change_required: z.literal(true) })
  .meta({ id: 'PasswordChangeRequiredResponse' })
export type PasswordChangeRequiredResponse = z.infer<typeof passwordChangeRequiredResponseSchema>

export const newAccountPasswordSchema = accountPasswordSchema
  .max(1024)
  .refine((value) => !value.includes('\0'), {
    message: 'Passwords cannot contain a null character',
  })

export const adminResetPasswordBodySchema = z
  .object({
    confirm_username: z.string().min(1),
    new_password: newAccountPasswordSchema,
  })
  .meta({
    id: 'AdminResetPasswordBody',
    description: 'Set an account password without changing its passkeys.',
  })

export type AdminResetPasswordBody = z.infer<typeof adminResetPasswordBodySchema>

export const changeAccountPasswordBodySchema = z
  .object({
    current_password: accountPasswordSchema.max(1048576),
    new_password: newAccountPasswordSchema,
  })
  .meta({
    id: 'ChangeAccountPasswordBody',
    description: 'Change your password by proving your current password.',
  })

export type ChangeAccountPasswordBody = z.infer<typeof changeAccountPasswordBodySchema>
