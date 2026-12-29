import express from 'express'
import supertest from 'supertest'
import { afterEach, expect, test, vi } from 'vitest'

import { deviceLinks } from '../services/device-links.ts'
import { registerDeviceRoutes } from './device-routes.ts'
vi.mock('../services/device-links.ts', () => ({
  deviceGrants: () => ({}),
  deviceLinks: { user: vi.fn().mockResolvedValue(null) },
}))
function setup() {
  const app = express()
  app.use(express.json())
  registerDeviceRoutes(
    app,
    (_req, res) => {
      res.sendStatus(401)
    },
    'https://example.org',
    vi.fn(),
    async () => true,
  )
  return supertest(app)
}
afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})
test('Withings can verify the callback without resolving a user', async () => {
  const http = setup()
  await http.get('/webhooks/withings').expect(200, '')
  await http.head('/webhooks/withings').expect(200)
  expect(deviceLinks.user).not.toHaveBeenCalled()
})
test('only authenticated users can manage sources and start imports', async () => {
  const http = setup()
  for (const source of ['withings', 'wahoo']) {
    await http.get('/auth/' + source + '/connect').expect(401)
    await http.post('/auth/' + source + '/complete').expect(401)
    await http.post('/sync/' + source).expect(401)
  }
})
test('Wahoo requires its configured secret before resolving an account', async () => {
  vi.stubEnv('WAHOO_WEBHOOK_TOKEN', 'test-only')
  const http = setup()
  const event = { event: 'workout_summary', workout_summary: { workout_id: 123 }, user: { id: 8 } }
  await http.post('/webhooks/wahoo').send(event).expect(401)
  expect(deviceLinks.user).not.toHaveBeenCalled()
  await http
    .post('/webhooks/wahoo')
    .send({ ...event, webhook_token: 'test-only' })
    .expect(200)
  expect(deviceLinks.user).toHaveBeenCalledWith('wahoo', '8')
})
test('an unsigned Withings notice is acknowledged without resolving an account', async () => {
  await setup().post('/webhooks/withings').type('form').send({ userid: 1 }).expect(200)
  expect(deviceLinks.user).not.toHaveBeenCalled()
})
