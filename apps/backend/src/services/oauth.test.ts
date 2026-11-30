import { beforeEach, describe, expect, test, vi } from 'vitest'

import type { CentralDb } from './central-db.ts'

import { createAuthorizationCode, isOAuthAccessToken, registerClient } from './oauth.ts'

const createMockCentralDb = () =>
  ({
    createOAuthClient: vi.fn(),
    getOAuthClient: vi.fn(),
    saveAuthorizationCode: vi.fn(),
    consumeAuthorizationCode: vi.fn(),
    saveOAuthToken: vi.fn(),
    getOAuthToken: vi.fn(),
    revokeOAuthToken: vi.fn(),
    cleanupExpiredOAuth: vi.fn(),
  }) as unknown as CentralDb & {
    createOAuthClient: ReturnType<typeof vi.fn>
    getOAuthClient: ReturnType<typeof vi.fn>
    saveAuthorizationCode: ReturnType<typeof vi.fn>
    consumeAuthorizationCode: ReturnType<typeof vi.fn>
    saveOAuthToken: ReturnType<typeof vi.fn>
    getOAuthToken: ReturnType<typeof vi.fn>
    revokeOAuthToken: ReturnType<typeof vi.fn>
    cleanupExpiredOAuth: ReturnType<typeof vi.fn>
  }

describe('oauth service', () => {
  let mockDb: ReturnType<typeof createMockCentralDb>
  let deps: { centralDb: CentralDb }

  beforeEach(() => {
    vi.clearAllMocks()
    mockDb = createMockCentralDb()
    deps = { centralDb: mockDb }
  })

  describe('registerClient', () => {
    test('creates client with generated client_id', async () => {
      const result = await registerClient(deps, {
        client_name: 'Test Client',
        redirect_uris: ['https://example.com/callback'],
      })

      expect(result.client_id).toMatch(/^aur_/)
      expect(result.client_name).toBe('Test Client')
      expect(result.redirect_uris).toEqual(['https://example.com/callback'])
      expect(result.token_endpoint_auth_method).toBe('none')
      expect(mockDb.createOAuthClient).toHaveBeenCalledWith(
        expect.objectContaining({ client_name: 'Test Client' }),
      )
    })
  })

  test('registers a public client even when a secret-based auth method is requested', async () => {
    const result = await registerClient(deps, {
      client_name: 'Test Client',
      redirect_uris: ['https://example.com/callback'],
      token_endpoint_auth_method: 'client_secret_post',
    } as Parameters<typeof registerClient>[1])

    expect(result.token_endpoint_auth_method).toBe('none')
    expect(result).not.toHaveProperty('client_secret')
  })

  describe('createAuthorizationCode', () => {
    test('rejects unknown client_id', async () => {
      mockDb.getOAuthClient.mockResolvedValue(null)

      await expect(
        createAuthorizationCode(deps, {
          generation: 0,
          client_id: 'unknown',
          username: 'testuser',
          redirect_uri: 'https://example.com/cb',
          code_challenge: 'abc',
          code_challenge_method: 'S256',
        }),
      ).rejects.toThrow('Unknown client_id')
    })

    test('rejects invalid redirect_uri', async () => {
      mockDb.getOAuthClient.mockResolvedValue({
        client_id: 'aur_test',
        client_name: 'Test',
        redirect_uris: ['https://example.com/cb'],
        token_endpoint_auth_method: 'none',
        created_at: new Date(),
      })

      await expect(
        createAuthorizationCode(deps, {
          generation: 0,
          client_id: 'aur_test',
          username: 'testuser',
          redirect_uri: 'https://evil.com/cb',
          code_challenge: 'abc',
          code_challenge_method: 'S256',
        }),
      ).rejects.toThrow('Invalid redirect_uri')
    })

    test('rejects non-S256 code_challenge_method', async () => {
      mockDb.getOAuthClient.mockResolvedValue({
        client_id: 'aur_test',
        client_name: 'Test',
        redirect_uris: ['https://example.com/cb'],
        token_endpoint_auth_method: 'none',
        created_at: new Date(),
      })

      await expect(
        createAuthorizationCode(deps, {
          generation: 0,
          client_id: 'aur_test',
          username: 'testuser',
          redirect_uri: 'https://example.com/cb',
          code_challenge: 'abc',
          code_challenge_method: 'plain',
        }),
      ).rejects.toThrow('Only S256')
    })
  })

  describe('isOAuthAccessToken', () => {
    test('returns true for aur_at_ prefix', () => {
      expect(isOAuthAccessToken('aur_at_something')).toBe(true)
    })

    test('returns false for AES token', () => {
      expect(isOAuthAccessToken('abc123-def456-ghi789')).toBe(false)
    })

    test('returns false for refresh token', () => {
      expect(isOAuthAccessToken('aur_rt_something')).toBe(false)
    })
  })
})
