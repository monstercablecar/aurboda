import type * as Dns from 'node:dns'

import { afterEach, describe, expect, test, vi } from 'vitest'

const resolver = vi.hoisted(() => ({ lookup: vi.fn() }))
vi.mock('node:dns', async (original) => {
  const actual = await original<typeof Dns>()
  return { ...actual, default: { ...actual, lookup: resolver.lookup } }
})
vi.mock('node:dns/promises', () => ({
  default: { lookup: vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]) },
}))

import { safeFetchDelete, safeFetchGet, safeFetchPost } from './safe-fetch.ts'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('the connected address is checked after preliminary DNS validation', () => {
  for (const scheme of ['http', 'https']) {
    for (const method of ['GET', 'POST', 'DELETE']) {
      test(`${method} ${scheme} rejects rebinding despite transport and proxy overrides`, async () => {
        resolver.lookup.mockImplementation((_host, options, callback) =>
          options.all
            ? callback(null, [{ address: '127.0.0.1', family: 4 }])
            : callback(null, '127.0.0.1', 4),
        )
        vi.stubEnv('HTTP_PROXY', 'http://127.0.0.1:1')
        vi.stubEnv('HTTPS_PROXY', 'http://127.0.0.1:1')
        const bypass = vi.fn(() => {
          throw new Error('unsafe transport used')
        })
        const config = {
          proxy: { host: '127.0.0.1', port: 1 },
          socketPath: '/tmp/unsafe-fetch.sock',
          transport: { request: bypass },
          adapter: bypass,
          httpVersion: 2 as const,
          http2Options: { createConnection: bypass },
          lookup: bypass,
          baseURL: 'http://127.0.0.1',
          allowAbsoluteUrls: false,
          maxRedirects: 10,
        }
        const url = `${scheme}://rebinding.invalid/resource`
        const result =
          method === 'GET'
            ? safeFetchGet(url, config)
            : method === 'POST'
              ? safeFetchPost(url, {}, config)
              : safeFetchDelete(url, {}, config)
        await expect(result).rejects.toMatchObject({ code: 'private_address' })
        expect(resolver.lookup).toHaveBeenCalled()
        expect(bypass).not.toHaveBeenCalled()
      })
    }
  }
})
