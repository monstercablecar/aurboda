export const isFeedbackPath = (url: string | undefined): boolean =>
  /^\/(?:api\/)?(?:admin\/)?feedback(?:\/|$|[?#])/i.test((url ?? '').replace(/^https?:\/\/[^/]+/i, ''))
