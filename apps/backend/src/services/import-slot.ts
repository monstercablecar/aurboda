import type { RequestHandler, Request } from 'express'
const active = new Set<string>()
const leases = new WeakMap<Request, { processing: boolean; release: () => void }>()

/** Reserve before buffering. An aborted socket must not free a running import's slot. */
export const importSlot: RequestHandler = (req, res, next) => {
  const user = req.user
  if (!user) {
    res.status(401).json({ success: false, error: 'Sign in first' })
    return
  }
  if (active.has(user) || active.size >= 8) {
    res.status(429).json({ success: false, error: 'An import is already running. Try again shortly.' })
    return
  }
  active.add(user)
  const lease = {
    processing: false,
    release: () => {
      if (!leases.delete(req)) return
      active.delete(user)
    },
  }
  leases.set(req, lease)
  const releaseUpload = () => {
    if (!lease.processing) lease.release()
  }
  res.once('finish', releaseUpload)
  res.once('close', releaseUpload)
  next()
}
export const processImport =
  <Result>(
    handler: RequestHandler<Record<string, never>, Result>,
  ): RequestHandler<Record<string, never>, Result> =>
  async (req, res, next) => {
    const lease = leases.get(req)
    if (!lease || req.aborted || res.destroyed) {
      lease?.release()
      return
    }
    lease.processing = true
    try {
      await handler(req, res, next)
    } finally {
      lease.release()
    }
  }
