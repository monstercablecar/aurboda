#!/bin/sh
# Run once from a fresh checkout. Never replace existing installation credentials.
set -eu
cd "$(dirname "$0")/.."
umask 077
if [ -e .env ] || [ -L .env ]; then
  echo "Existing .env left unchanged. Reuse the original credentials for upgrades." >&2
  exit 1
fi
db=$(openssl rand -hex 32)
session=$(openssl rand -base64 24)
[ "${#db}" -eq 64 ] && [ "${#session}" -eq 32 ] && [ "$db" != "$session" ] || exit 1
tmp=$(mktemp .env.XXXXXXXX)
trap 'rm -f "$tmp"' EXIT
printf 'DB_PASSWORD=%s\nSESSION_SECRET=%s\nAPP_PORT=8080\nAPP_ORIGIN=http://localhost:8080\n' "$db" "$session" > "$tmp"
ln "$tmp" .env
echo 'Created .env. Keep it private and back it up with your database.'
