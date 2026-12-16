import { typedRouter, type AnyMiddleware } from '../typed-router.ts'

// This directory is a read-only mount containing only the signed release and manifest.
export const androidUpdates = (auth: AnyMiddleware, admin: AnyMiddleware, root = '/opt/aurboda-updates') => {
  const router = typedRouter()
  router.use((_req, res, next) => {
    res.set({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Accel-Buffering': 'no',
    })
    next()
  })
  for (const name of ['version.json', 'aurboda.apk']) {
    router.get('/' + name, auth, admin, (_req, res) => {
      if (name === 'aurboda.apk') res.attachment(name).type('application/vnd.android.package-archive')
      res.sendFile(name, { root, cacheControl: false, lastModified: false, dotfiles: 'deny' })
    })
  }
  return router
}
