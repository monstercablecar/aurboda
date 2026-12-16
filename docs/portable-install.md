# Install the customized Aurboda distribution

Use a computer with Git, OpenSSL, a POSIX shell, Docker Engine and Docker Compose v2. Docker Desktop with a Linux shell works for the commands below. The server builds from this checkout. No existing server, signing keys or account data are needed. The app runs on Android 14 or later.

## First installation

On a computer you control, run these commands in a fresh directory.

```sh
git clone --branch feat/foghouse-customizations https://github.com/monstercablecar/aurboda.git
cd aurboda
sh scripts/init-compose.sh
BUILD_SHA="$(git rev-parse HEAD)" docker compose up -d --build --wait
curl -fsS http://localhost:8080/api/status
```

Open [Aurboda](http://localhost:8080) on the same computer. **The first registered account becomes administrator.** Create it before allowing other users to connect. In the admin settings, close registration or require invitations. The initial setup binds to loopback only. Keep the generated `.env` secret. Save it with your backups and never regenerate it on an existing installation. The database and resource files use persistent volumes. Keep the same checkout directory name or set a consistent Compose project name so upgrades find them.

If port 8080 is taken, change both `APP_PORT` and `APP_ORIGIN` in `.env` before starting. For phone access, configure a trusted HTTPS reverse proxy on the same computer, forwarding to the loopback port. Set `APP_ORIGIN` to the externally reachable HTTPS origin without a trailing slash, then run `docker compose up -d --wait`. Keep PostgreSQL private. Configure any provider credentials and redirect URLs separately.

## Android

**Before upgrading**, open the old app on the original server and account, sync pending Add entries and confirm that they arrived. Earlier builds did not record which account owned those entries. This version leaves unassigned entries on the device and never uploads them automatically. The first Health Connect sync for each server and account starts with a fresh seven-day read.

[Download the signed APK](https://github.com/monstercablecar/aurboda/releases/latest/download/aurboda.apk) from [this fork's releases](https://github.com/monstercablecar/aurboda/releases/latest). Check the SHA-256 against the release checksums. Install it, enter your own HTTPS origin (without `/api`), then sign in. On a phone, localhost refers to the phone itself. Grant only the Health Connect and Usage Access permissions you want. Run Sync Now and check Data Sources.

This build checks this fork's GitHub releases. Android asks before installing an update. See [Android signing and compatibility](fork-android-releases.md) before changing from a different signer or update channel. Do not uninstall an existing app with unsynced data.

## Back up and upgrade

Use a private directory outside the checkout. The following cold backup stops both services so the database, roles and uploaded resources agree. Keep the backup encrypted and restrict access. For this physical backup, restore on a compatible platform with the same PostgreSQL major version and PostGIS image. Record and retain the original images before changing database versions.

```sh
set -eu
umask 077
backup="$HOME/aurboda-backup-$(date +%Y%m%d-%H%M%S)"
mkdir -m 700 "$backup"
cp .env "$backup/.env"
git rev-parse HEAD > "$backup/commit"
docker compose images > "$backup/images"
docker compose stop
docker compose run --rm -T --no-deps --entrypoint tar postgres -C /var/lib/postgresql/data -cf - . > "$backup/postgres.tar"
docker compose run --rm -T --no-deps --entrypoint tar aurboda -C /data/resources -cf - . > "$backup/resources.tar"
tar -tf "$backup/postgres.tar" | grep -x './PG_VERSION'
tar -tf "$backup/resources.tar" > /dev/null
docker compose start
```

If a backup command fails, restart with `docker compose start` and resolve the error before upgrading. After verifying a backup, run `git pull --ff-only` on the customization branch and repeat the build and status commands above. If Git reports local edits, preserve them and review the differences before proceeding. Never remove volumes during an upgrade.

## Restore or roll back

Use a separate fresh clone and a new, unused Compose project name. Set `backup` to your trusted backup directory. Stop the original stack or use another computer. Do not operate two active copies of the same account integrations. Keep the original volumes intact until recovery is verified.

```sh
set -eu
export COMPOSE_PROJECT_NAME=aurboda-recovered
git checkout --detach "$(cat "$backup/commit")"
test ! -e .env
cp "$backup/.env" .env
chmod 600 .env
BUILD_SHA="$(git rev-parse HEAD)" docker compose build
docker compose run --rm -T --no-deps --entrypoint sh postgres -ec 'cd /var/lib/postgresql/data; test -z "$(ls -A)"; tar -xpf -' < "$backup/postgres.tar"
docker compose run --rm -T --no-deps --entrypoint sh aurboda -ec 'cd /data/resources; test -z "$(ls -A)"; tar -xpf -' < "$backup/resources.tar"
docker compose up -d --wait
```

Keep using the recovery project name for subsequent commands. Check the status endpoint, sign in, inspect records and open a saved resource. Reconfigure the proxy and integrations if the address changed. Before upgrading a recovered checkout, switch back to the customization branch and review changes since the saved commit.
