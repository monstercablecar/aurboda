**Before upgrading**, open the old app on the original server and account, sync pending Add entries and confirm that they arrived. Earlier builds did not record which account owned those entries. This version leaves unassigned entries on the device and never uploads them automatically. The first Health Connect sync for each server and account starts with a fresh seven-day read.

This build includes Health Connect sync recovery, account logout, assessment links and signed updates from this fork. [Set up your own server](https://github.com/monstercablecar/aurboda/blob/feat/foghouse-customizations/docs/portable-install.md), then enter its HTTPS address on the sign-in screen.

This fork release brings native Android Usage Access to the existing Aurboda app alongside Health Connect. **Usage → Setup** opens Android's usage permission settings and enables account-scoped collection. Usage graphs and Timeline use the configured Aurboda server. ActivityWatch stays optional, with manual JSON export import on its integration pages.

Downloads: `aurboda.apk`, `version.json`, `release-metadata.json`, and `SHA256SUMS.txt`.

**First fork installation:** this APK uses package `net.aurboda` and a dedicated fork certificate. It cannot update an official or differently signed Aurboda installation in place. Replacing an existing installation can remove local settings and unsynchronized queues; do not uninstall or clear data merely to try the APK. Already synchronized server history is retained. Future releases signed by this fork can update this fork installation normally.

The app remains Aurboda, with its existing authorship and AGPL license. No server image is published by this release. Native Android behavior must still be verified on the physical device.

See [fork release documentation](https://github.com/monstercablecar/aurboda/blob/feat/foghouse-customizations/docs/fork-android-releases.md) for signing, update-channel and recovery details.
