import { newAccountPasswordSchema } from '@aurboda/api-spec'
import { randomUUID } from 'node:crypto'
import saslprep from 'pg/lib/crypto/saslprep.js'

import type { Queryable } from '../db/pool.ts'

import { isInvalidPasswordError, loginToUserDb, setUserPassword, userDbName } from '../db/connection.ts'
import { isValidUsername } from './account-signup.ts'
import { lockAuthAccount } from './central-auth-sessions.ts'

export type PasswordChangeResult =
  | { ok: true; sign_in_required?: boolean }
  | { ok: false; status: 400 | 401 | 403 | 404 | 409; error: string }

export interface AccountPasswords {
  resetAccountPassword: (actor: string, username: string, password: string) => Promise<PasswordChangeResult>
  changeAccountPassword: (
    username: string,
    currentPassword: string,
    password: string,
    expectedResetId?: string,
  ) => Promise<PasswordChangeResult>
  withPasswordLogin: <T>(
    username: string,
    run: (resetId: string | null, tx: Queryable) => Promise<T>,
  ) => Promise<T>
  setRecoveryPassword: (username: string, password: string, tx?: Queryable) => Promise<void>
}

type Transaction = <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T>

const lockExistingAuthAccount = async (tx: Queryable, username: string): Promise<boolean> => {
  try {
    await lockAuthAccount(tx, username)
    return true
  } catch (error) {
    if (error instanceof Error && error.message === 'unauthenticated') return false
    throw error
  }
}

export const createAccountPasswords = (
  transaction: Transaction,
  verifyPassword: (username: string, password: string) => Promise<unknown> = loginToUserDb,
): AccountPasswords => {
  const change = async (
    actor: string,
    username: string,
    password: string,
    currentPassword?: string,
    expectedResetId?: string,
  ): Promise<PasswordChangeResult> => {
    if (!isValidUsername(actor) || !isValidUsername(username)) {
      return { error: 'Account not found', ok: false, status: 404 }
    }
    if (!newAccountPasswordSchema.safeParse(password).success) {
      return {
        error: 'Choose a password of 1–1024 characters without null characters.',
        ok: false,
        status: 400,
      }
    }
    return transaction(async (tx) => {
      if (currentPassword === undefined) {
        const admin = await tx.query('SELECT username FROM admins WHERE username = $1 FOR SHARE', [actor])
        const deletedActor = await tx.query('SELECT 1 FROM deleted_usernames WHERE username = $1', [actor])
        if (admin.rowCount !== 1 || deletedActor.rowCount) {
          return { error: 'Forbidden', ok: false, status: 403 }
        }
      }
      const target = await tx.query(
        `SELECT 1 FROM pg_roles r JOIN pg_database d ON d.datdba = r.oid
         WHERE r.rolname = $1 AND d.datname = $2 AND r.rolcanlogin
           AND NOT (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
           AND NOT EXISTS (SELECT 1 FROM deleted_usernames WHERE username = $1)`,
        [username, userDbName(username)],
      )
      if (target.rowCount !== 1) return { error: 'Account not found', ok: false, status: 404 }
      if (!(await lockExistingAuthAccount(tx, username))) {
        return { error: 'Account not found', ok: false, status: 404 }
      }
      // The row lock serializes current-password proof with admin and self-service changes.
      const account = await tx.query<{ password_reset_id: string | null }>(
        'SELECT password_reset_id FROM user_accounts WHERE username = $1 FOR UPDATE',
        [username],
      )
      if (account.rowCount !== 1) {
        return {
          error: 'Account setup is incomplete. Try again after server maintenance.',
          ok: false,
          status: 409,
        }
      }
      if (currentPassword !== undefined) {
        if (expectedResetId !== undefined && account.rows[0].password_reset_id !== expectedResetId) {
          return { error: 'Sign in again to change your password.', ok: false, status: 401 }
        }
        if (saslprep(currentPassword) === saslprep(password)) {
          return { error: 'Choose a different password from your current password.', ok: false, status: 400 }
        }
        try {
          await verifyPassword(username, currentPassword)
        } catch (error) {
          if (isInvalidPasswordError(error)) {
            return { error: 'Current password is incorrect.', ok: false, status: 401 }
          }
          throw error
        }
      }
      // Role credentials and login-method metadata commit together on this checked-out connection.
      await setUserPassword(tx, username, password)
      const resetId = currentPassword === undefined ? randomUUID() : null
      await tx.query(
        'UPDATE user_accounts SET password_login = TRUE, password_reset_id = $2 WHERE username = $1',
        [username, resetId],
      )
      return currentPassword === undefined
        ? { ok: true }
        : { ok: true, sign_in_required: account.rows[0].password_reset_id !== null }
    })
  }
  return {
    withPasswordLogin: (username, run) =>
      transaction(async (tx) => {
        await lockAuthAccount(tx, username)
        const result = await tx.query<{ password_reset_id: string | null }>(
          'SELECT password_reset_id FROM user_accounts WHERE username = $1 FOR UPDATE',
          [username],
        )
        return run(result.rows[0]?.password_reset_id ?? null, tx)
      }),
    setRecoveryPassword: (username, password, currentTx) => {
      const write = async (tx: Queryable) => {
        if (!isValidUsername(username) || !password) throw new Error('Invalid recovery password change')
        await lockAuthAccount(tx, username)
        const account = await tx.query('SELECT username FROM user_accounts WHERE username = $1 FOR UPDATE', [
          username,
        ])
        if (account.rowCount !== 1) throw new Error('Account setup incomplete')
        await setUserPassword(tx, username, password)
        await tx.query('UPDATE user_accounts SET password_login = TRUE WHERE username = $1', [username])
      }
      return currentTx ? write(currentTx) : transaction(write)
    },
    changeAccountPassword: async (username, currentPassword, password, expectedResetId) => {
      if (typeof currentPassword !== 'string' || currentPassword.length === 0) {
        return { error: 'Current password is required.', ok: false, status: 400 }
      }
      return change(username, username, password, currentPassword, expectedResetId)
    },
    resetAccountPassword: (actor, username, password) => change(actor, username, password),
  }
}
