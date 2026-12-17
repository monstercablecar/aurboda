# Fork Android APK releases

The `monstercablecar/aurboda` fork publishes the existing Aurboda Android application, package `net.aurboda`, with a dedicated fork signing certificate. It contains Health Connect and native Usage Access in one app. ActivityWatch remains optional, including manual export import. Product name, upstream authorship and license stay unchanged.

Download the APK from [fork releases](https://github.com/monstercablecar/aurboda/releases/latest). Fork installations check `https://github.com/monstercablecar/aurboda/releases/latest/download/version.json`; each manifest points to an immutable tag-specific APK. Android continues to require confirmation for installation.

## First installation and existing app data

**Before upgrading**, open the old app on the original server and account, sync pending Add entries and confirm that they arrived. Earlier builds did not record which account owned those entries. This version leaves unassigned entries on the device and never uploads them automatically. The first Health Connect sync for each server and account starts with a fresh seven-day read.

The fork certificate differs from the official upstream, debug and earlier separate companion certificates. Android cannot install this first fork APK over one of those installations as an ordinary update. It does not create a second Aurboda package. Do not uninstall or clear a working installation merely to test compatibility: replacing it can remove local settings, sign-in state and pending uploads. Already synchronized server records remain on the server, and Health Connect has its own store and permissions. No automatic migration of another app's private queue is claimed.

Once this fork-signed app is installed, later fork releases retain its package and certificate and can update it in place. Native Usage Access must be granted separately in Android settings, followed by enabling collection in **Usage → Setup**. A server or web update cannot add a native Android permission to an older APK.

## Requesting a release

Change only the intended release request in `.github/fork-android-release.json` as part of a reviewed PR into `feat/foghouse-customizations`. Increment `version_code` above every published fork APK, keeping it within Android's 1–2100000000 range. The initial fork code is 1000001. The pinned `certificate_sha256` must not change for routine updates.

Merging a changed request explicitly triggers `.github/workflows/fork-android.yml`. Ordinary application commits do not publish an APK. The release request targets the customization branch. A manual dispatch is also supported when GitHub exposes the workflow, but only for the customization branch. Pull requests and other repositories/branches cannot enter the release jobs.

The workflow:

1. Checks the exact current public customization-branch commit and waits for its repository CI Gate.
2. Uses locked dependencies and runs Android and release-control tests before loading signing material.
3. Signs in the `fork-android-signing` environment, verifies the pinned certificate, package, version, non-debuggable build and compiled update channel, and removes temporary signing files.
4. Transfers only the APK, `version.json`, `release-metadata.json` and `SHA256SUMS.txt` to the publication job.
5. Rechecks the exact source and APK, creates a draft release, uploads and downloads its assets for comparison, and only then publishes it as latest. Public downloads are fetched and verified again.

Only the publisher has a writable repository token. Both release environments must allow only `feat/foghouse-customizations`. The signing environment holds `FORK_ANDROID_KEYSTORE_BASE64`, `FORK_ANDROID_KEYSTORE_PASSWORD` and `FORK_ANDROID_KEY_PASSWORD`; alias `aurboda-fork` is fixed. No Aurboda account token is embedded. Keep a recoverable signing-key/password backup outside Git. Losing this key prevents ordinary updates to installed fork copies.

Releases are serialized with cancellation disabled. Published releases/tags are never deleted, replaced or reused. An interrupted draft can resume only with the same source and matching asset bytes. If a rebuilt artifact differs, use the original retained workflow artifact to resume; do not overwrite the draft or published APK. A new release requires a larger code. Source commits, certificate fingerprint and APK digest are included in release metadata.

## Update verification and publication boundaries

The GitHub updater accepts HTTPS release URLs only from its own configured repository and rejects unsafe version names. Before offering or starting installation, it checks the downloaded or cached APK's package, announced version and signing certificate against the installed app. Android's installer remains the final authority for APK integrity and installation. Signing-key rotation is not supported by this fork release procedure.

Release only from clean public source. Never build a public APK from a private deployment checkout, include private features or operational files, upload signing material as an artifact, or modify upstream/Docker publication guards as part of an APK release. The existing server deployment and its data are separate from this pipeline.

Run `python3 -m unittest discover -s scripts -p 'fork_android_release_test.py'` and the Android suite before release. For a release rehearsal, use a disposable emulator; physical device permission, background synchronization and first-install migration remain separate checks.

## Optional self-hosted updates

For a separate, privately signed GitHub-flavor build, set `VERSION_JSON_URL` to
`https://app.example.org/api/admin/android-updates/version.json`, replacing the example origin with your own HTTPS server. The existing public release workflow stays on GitHub. Store builds use their store. Keep the signing key, server configuration and APK outside the repository.

Mount a directory read-only at `/opt/aurboda-updates` on the backend. Provide `aurboda.apk` and a `version.json` object with a positive integer `versionCode`, matching `versionName` such as `1.0.42` for code 42, lowercase hexadecimal `sha256`, and byte count `size` (at most 200 MiB). Replace the APK atomically before replacing the manifest. Only administrators can retrieve either file.

Install the first compatible build from Settings → Android updates in a signed-in administrator browser. Use the same package and signing key and a higher version code for subsequent builds. The app checks when open and signed in to the configured origin, then every six hours while active. Failed checks retry after 30 minutes. It verifies the file size, digest, package, version and signer before offering installation. Android requires confirmation.
