This fork release brings native Android Usage Access to the existing Aurboda app alongside Health Connect. **Usage → Setup** opens Android's usage permission settings and enables account-scoped collection. Usage graphs and Timeline use the configured Aurboda server. ActivityWatch stays optional, with manual JSON export import on its integration pages.

Downloads: `aurboda.apk`, `version.json`, `release-metadata.json`, and `SHA256SUMS.txt`.

**First fork installation:** this APK uses package `net.aurboda` and a dedicated fork certificate. It cannot update an official or differently signed Aurboda installation in place. Replacing an existing installation can remove local settings and unsynchronized queues; do not uninstall or clear data merely to try the APK. Already synchronized server history is retained. Future releases signed by this fork can update this fork installation normally.

The app remains Aurboda, with its existing authorship and AGPL license. No server image is published by this release. Native Android behavior must still be verified on the physical device.

See [fork release documentation](https://github.com/monstercablecar/aurboda/blob/feat/foghouse-customizations/docs/fork-android-releases.md) for signing, update-channel and recovery details.
