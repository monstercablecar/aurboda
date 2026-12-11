import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

import type { Queryable } from './db/pool.ts'
import type { AuthSessionsApi } from './services/central-auth-sessions.ts'

import { isValidUsername } from './services/account-signup.ts'

export type SessionIdentity =
  | { purpose: 'session'; username: string }
  | { purpose: 'password_change'; username: string; reset_id: string }

export interface Auth {
  generation?: (username: string) => Promise<number>
  issue?: (username: string, generation: number, parent?: string, tx?: Queryable) => Promise<string>
  identity?: (token: string) => Promise<SessionIdentity | null>
  authenticate?: (token: string) => Promise<string | null>
  revoke?: (token: string) => Promise<void>
  createToken: (username: string) => string
  getUsernameFromToken: (token: string) => string
  createPasswordResetToken: (username: string, resetId: string) => string
  getSessionFromToken: (token: string) => SessionIdentity
}

export function createAuth(sessionSalt: string): Auth {
  if (!sessionSalt || Buffer.from(sessionSalt).length !== 32) {
    throw new Error('SESSION_SECRET must be set and be exactly 32 bytes (256 bits)')
  }

  const encrypt = (payload: string): string => {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', sessionSalt, iv)
    return (
      cipher.update(payload, 'utf8', 'base64') +
      cipher.final('base64') +
      `-${iv.toString('base64')}-${cipher.getAuthTag().toString('base64')}`
    )
  }
  const decrypt = (token: string): string => {
    if (!token) throw new Error('unauthenticated')

    const parts = token.split('-')
    if (parts.length !== 3) throw new Error('unauthenticated')

    const [encrypted, iv, tag] = parts

    try {
      const decipher = createDecipheriv('aes-256-gcm', sessionSalt, Buffer.from(iv, 'base64'))
      decipher.setAuthTag(Buffer.from(tag, 'base64'))
      return decipher.update(encrypted, 'base64', 'utf8') + decipher.final('utf8')
    } catch {
      throw new Error('unauthenticated')
    }
  }
  const getSessionFromToken = (token: string): SessionIdentity => {
    const payload = decrypt(token)
    if (isValidUsername(payload)) return { purpose: 'session', username: payload }
    try {
      const value: unknown = JSON.parse(payload)
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const session = value as Record<string, unknown>
        if (
          Object.keys(session).sort().join(',') === 'purpose,reset_id,username' &&
          session.purpose === 'password_change' &&
          typeof session.username === 'string' &&
          isValidUsername(session.username) &&
          typeof session.reset_id === 'string' &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(session.reset_id)
        ) {
          return { purpose: 'password_change', username: session.username, reset_id: session.reset_id }
        }
      }
    } catch {}
    throw new Error('unauthenticated')
  }
  return {
    createToken: (username) => {
      if (!isValidUsername(username)) throw new Error('Invalid username')
      return encrypt(username)
    },
    createPasswordResetToken: (username, resetId) => {
      const token = encrypt(JSON.stringify({ purpose: 'password_change', username, reset_id: resetId }))
      getSessionFromToken(token)
      return token
    },
    getSessionFromToken,
    getUsernameFromToken: (token) => {
      const session = getSessionFromToken(token)
      if (session.purpose !== 'session') throw new Error('unauthenticated')
      return session.username
    },
  }
}

export const createPersistentAuth = (
  sessions: AuthSessionsApi,
  resetCodec?: Pick<Auth, 'createPasswordResetToken' | 'getSessionFromToken'>,
): Auth => {
  const resetIdentity = (token: string): SessionIdentity => {
    const identity = resetCodec?.getSessionFromToken(token)
    if (identity?.purpose !== 'password_change') throw new Error('unauthenticated')
    return identity
  }
  return {
    createToken: () => {
      throw new Error('Persistent sessions require asynchronous issuance')
    },
    getUsernameFromToken: () => {
      throw new Error('Persistent sessions require database validation')
    },
    createPasswordResetToken: (username, resetId) => {
      if (!resetCodec) throw new Error('Password reset codec unavailable')
      return resetCodec.createPasswordResetToken(username, resetId)
    },
    getSessionFromToken: resetIdentity,
    identity: async (token) => {
      const username = await sessions.resolveSession(token)
      if (username) return { purpose: 'session', username }
      try {
        return resetIdentity(token)
      } catch {
        return null
      }
    },
    generation: sessions.getAuthGeneration,
    issue: sessions.issueSession,
    authenticate: sessions.resolveSession,
    revoke: sessions.revokeSession,
  }
}

export const authenticateSession = async (auth: Auth, token: string): Promise<SessionIdentity | null> => {
  if (auth.identity) return auth.identity(token)
  if (auth.authenticate) {
    const username = await auth.authenticate(token)
    return username ? { purpose: 'session', username } : null
  }
  return auth.getSessionFromToken(token)
}

export const authenticate = async (auth: Auth, token: string): Promise<string | null> =>
  auth.authenticate ? auth.authenticate(token) : auth.getUsernameFromToken(token)

export const issueSession = async (
  auth: Auth,
  user: string,
  generation: number,
  parent?: string,
  tx?: Queryable,
): Promise<string> => (auth.issue ? auth.issue(user, generation, parent, tx) : auth.createToken(user))

export const authGeneration = async (auth: Auth, user: string): Promise<number> =>
  auth.generation ? auth.generation(user) : 0
