import { randomBytes } from 'node:crypto'

import type { Queryable } from '../db/pool.ts'

import { hashSessionToken, lockAuthAccount } from './central-auth-sessions.ts'

export const UPLOAD_KEYS_TABLE = `
CREATE TABLE IF NOT EXISTS upload_keys (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 username VARCHAR(255) NOT NULL REFERENCES account_auth_state(username) ON DELETE CASCADE,
 generation INTEGER NOT NULL, token_hash TEXT NOT NULL UNIQUE,
 source TEXT NOT NULL CHECK (source IN ('activitywatch','android-usage')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS upload_keys_owner ON upload_keys(username);
`
export type UploadSource = 'activitywatch' | 'android-usage'
export interface UploadKey {
  id: string
  source: UploadSource
  created_at: Date
  expires_at: Date
}
export function sourceForUpload(method: string, path: string): UploadSource | null {
  if (method !== 'POST') return null
  const match = /^(?:\/api)?\/sync\/(activitywatch|android-usage)\/?$/.exec(path)
  return (match?.[1] as UploadSource | undefined) ?? null
}
export async function resolveUpload(tx: Queryable, token: string, source: UploadSource) {
  if (!/^aur_pat_[A-Za-z0-9_-]{43}$/.test(token)) return null
  const result = await tx.query<{ username: string }>(
    `SELECT k.username FROM upload_keys k JOIN account_auth_state a USING(username)
 WHERE k.generation=a.generation AND k.token_hash=$1 AND k.source=$2 AND k.expires_at>clock_timestamp()
 AND NOT EXISTS(SELECT 1 FROM deleted_usernames d WHERE d.username=k.username)`,
    [hashSessionToken(token), source],
  )
  return result.rows[0]?.username ?? null
}
export type KeyChange = { source: UploadSource; days: number }
export function validChange(body: unknown): body is KeyChange {
  if (!body || typeof body !== 'object') return false
  const { days, source } = body as KeyChange
  return (
    Number.isInteger(days) &&
    days >= 1 &&
    days <= 3650 &&
    (source === 'activitywatch' || source === 'android-usage')
  )
}
export async function manageKeys(tx: Queryable, user: string, parent: string) {
  const generation = await lockAuthAccount(tx, user)
  const session = await tx.query(
    'SELECT 1 FROM auth_sessions WHERE username=$1 AND token_hash=$2 AND generation=$3 AND revoked_at IS NULL FOR UPDATE',
    [user, hashSessionToken(parent), generation],
  )
  if (!session.rows.length) return null
  await tx.query(
    "DELETE FROM upload_keys WHERE username=$1 AND (generation<>$2 OR expires_at<NOW()-interval '30 days')",
    [user, generation],
  )
  const list = async () =>
    (
      await tx.query<UploadKey>(
        'SELECT id,source,created_at,expires_at FROM upload_keys WHERE username=$1 AND generation=$2 ORDER BY created_at DESC',
        [user, generation],
      )
    ).rows
  return {
    list,
    create: async ({ source, days }: KeyChange) => {
      if ((await list()).length >= 50) return null
      const token = 'aur_pat_' + randomBytes(32).toString('base64url')
      const result = await tx.query<UploadKey>(
        `INSERT INTO upload_keys(username,generation,source,token_hash,expires_at)
 VALUES($1,$2,$3,$4,NOW()+$5::integer*interval '1 day') RETURNING id,source,created_at,expires_at`,
        [user, generation, source, hashSessionToken(token), days],
      )
      return { key: result.rows[0], token }
    },
    update: async (id: string, { source, days }: KeyChange) =>
      (
        await tx.query(
          `UPDATE upload_keys SET source=$1,expires_at=NOW()+$2::integer*interval '1 day' WHERE username=$3 AND id=$4 AND generation=$5 AND expires_at>clock_timestamp()`,
          [source, days, user, id, generation],
        )
      ).rowCount === 1,
    revoke: async (id: string) =>
      (await tx.query('DELETE FROM upload_keys WHERE username=$1 AND id=$2', [user, id])).rowCount === 1,
  }
}
