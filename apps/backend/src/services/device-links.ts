import type { Queryable } from '../db/pool.ts'
import type { OAuthToken } from '../db/types.ts'
import type { OAuth2ClientDeps } from './oauth2-client.ts'

import { query } from '../db/connection.ts'
import { getOAuthToken, upsertOAuthToken, deleteOAuthToken, markOAuthTokenRefused } from '../db/oauth.ts'
import { getCentralDb } from './central-db.ts'
type Source = 'withings' | 'wahoo'
export const deviceLinks = {
  remove: async (provider: Source, user: string) =>
    getCentralDb().authTransaction(
      async (tx) =>
        (await tx.query('DELETE FROM device_links WHERE provider=$1 AND username=$2', [provider, user]))
          .rowCount === 1,
    ),
  id: async (provider: Source, user: string) =>
    getCentralDb().authTransaction(
      async (tx) =>
        (
          await tx.query<{ external_id: string }>(
            'SELECT external_id FROM device_links WHERE provider=$1 AND username=$2',
            [provider, user],
          )
        ).rows[0]?.external_id ?? null,
    ),
  user: async (provider: Source, id: string) =>
    getCentralDb().authTransaction(
      async (tx) =>
        (
          await tx.query<{ username: string }>(
            'SELECT username FROM device_links WHERE provider=$1 AND external_id=$2',
            [provider, id],
          )
        ).rows[0]?.username ?? null,
    ),
}

export async function reserveLink(
  tx: Queryable,
  source: Source,
  id: string,
  user: string,
  store: (slot: string) => Promise<void>,
) {
  if (!/^\d{1,30}$/.test(id)) throw new Error('Invalid account')
  const result = await tx.query<{ generation: string }>(
    `INSERT INTO device_links(provider,external_id,username) VALUES ($1,$2,$3)
 ON CONFLICT(provider,username) DO UPDATE SET external_id=EXCLUDED.external_id,generation=gen_random_uuid() RETURNING generation`,
    [source, id, user],
  )
  await store(source + ':' + result.rows[0].generation)
}

// The central transaction publishes a new pointer only after its isolated grant is durable.
export function deviceGrants(source: Source): Partial<OAuth2ClientDeps> {
  const slot = async (user: string) =>
    getCentralDb().authTransaction(async (tx) => {
      const row = (
        await tx.query<{ generation: string }>(
          'SELECT generation FROM device_links WHERE provider=$1 AND username=$2',
          [source, user],
        )
      ).rows[0]
      return row ? source + ':' + row.generation : null
    })
  const purgeInactive = async (user: string) => {
    const current = await slot(user)
    await query(user, 'DELETE FROM oauth_tokens WHERE provider LIKE $1 AND provider IS DISTINCT FROM $2', [
      source + ':%',
      current,
    ])
  }
  return {
    installGrant: async (user, id, grant) => {
      await getCentralDb().authTransaction((tx) =>
        reserveLink(tx, source, id, user, (provider) => upsertOAuthToken(user, { ...grant, provider })),
      )
      await purgeInactive(user)
    },
    getOAuthToken: async (user) => {
      const provider = await slot(user)
      return provider ? getOAuthToken(user, provider) : null
    },
    upsertOAuthToken: async (user, grant: OAuthToken) => {
      if (grant.provider !== (await slot(user))) throw new Error('Connection changed')
      await upsertOAuthToken(user, grant)
    },
    markOAuthTokenRefused: async (user, provider, refresh) => {
      if (provider === (await slot(user))) await markOAuthTokenRefused(user, provider, refresh)
    },
    deleteOAuthToken: async (user) => {
      const provider = await slot(user)
      if (provider) await deleteOAuthToken(user, provider)
      await purgeInactive(user)
    },
  }
}
