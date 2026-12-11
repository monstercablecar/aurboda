export const RESERVED_USERNAMES = [
  'postgres',
  'admin',
  'root',
  'administrator',
  'superuser',
  'system',
  'public',
  'guest',
  'test',
  'aurboda',
  'tags',
]

/** Shared role/database boundary for signup and recovery. */
export const USERNAME_REGEX = /^[a-z][a-z0-9_]{2,30}$/

export const isValidUsername = (user: string): boolean =>
  USERNAME_REGEX.test(user) && !RESERVED_USERNAMES.includes(user)

export const USERNAME_RULE_MESSAGE =
  'Username must be 3-31 characters, start with a letter, and contain only lowercase letters, numbers, and underscores'
