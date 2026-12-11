import { expect, test } from 'vitest'

import { isFeedbackPath } from './feedback-privacy.ts'

test.each([
  '/feedback',
  '/feedback/export',
  '/feedback?type=bug',
  '/api/feedback/screenshots/id',
  '/admin/feedback',
  'https://example.com/api/feedback',
  '/FEEDBACK/',
])('recognizes feedback route %s', (path) => {
  expect(isFeedbackPath(path)).toBe(true)
})
test.each([
  undefined,
  '',
  '/feedback-other',
  '/people/feedback',
  '/u/feedback/posts',
  '/api/status?next=/feedback',
  'https://feedback.example/api/status',
])('preserves unrelated audit and telemetry routes %s', (path) => {
  expect(isFeedbackPath(path)).toBe(false)
})
