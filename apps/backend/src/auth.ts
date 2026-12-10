import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

import { isValidUsername } from './services/account-signup.ts'

export type SessionIdentity =
  | { purpose: 'session'; username: string }
  | { purpose: 'password_change'; username: string; reset_id: string }

export interface Auth {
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
