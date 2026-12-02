# Native Android app usage

Aurboda can collect phone usage directly through Android UsageStatsManager. ActivityWatch is optional and remains an independent integration. Health Connect permissions are unrelated.

## Setup

Open **Usage → Setup** in the Android app, choose **Grant Usage Access**, and enable Aurboda in Android Settings. Return and enable **Collect and sync phone usage** for the signed-in account. This explicitly uploads foreground app identifiers, optional app labels, original session times, closure reasons and parser version to that account's server. No accessibility service, content scraping, ActivityWatch API key, or broad file permission is needed.

The Android package must include this native feature; updating the website alone cannot add Usage Access. An in-place APK update also requires the same signing certificate as the installed app. Do not uninstall a working app to resolve a signing mismatch without preserving its local settings and queued data.

## Collection and history

Collection runs without a network constraint; upload runs separately when connected. The private SQLite queue lives in Android's no-backup directory. WorkManager persists scheduling across process restarts/reboots, subject to Android scheduling and battery restrictions. Initial collection queries up to thirty days, in bounded daily windows, importing only what Android still retains. Android normally retains detailed events for only a few days: older totals visible elsewhere are not evidence that detailed sessions remain available.

Queries use UTC half-open day boundaries with a one-minute settling delay. The preceding completed day is replayed using its original parser state. Closed sessions have stable package/start/device identity, independent of upload batches. Replay can explicitly retract a derived session when a newly observed startup invalidates its boundaries or an earlier-starting replacement session fully covers it. The original observation remains stored and an empty query alone never retracts history. Acknowledged sessions can be replayed without duplication; pending sessions are retained offline. Queue capacity is bounded and exhaustion pauses collection with an error rather than discarding pending records. Sessions that Android never reports, or events that arrive beyond the replay window, cannot be reconstructed. Extended collection gaps may therefore lose history.

The parser tracks activity classes within each package and permits multiwindow overlap. Pauses, screen-off, keyguard lock and shutdown close observed sessions. Startup discards unmatched state. Sessions spanning more than twenty-four hours are treated as missing-boundary observations and omitted, rather than counting a potentially stale open session across missing history. Unmatched pauses never invent a start; open sessions never acquire an invented end. Ambiguous STOPPED events are ignored so a delayed stop cannot truncate a newer same-class session. Multiple instances of the same activity class cannot be distinguished by Android's public event interface. App sessions are observations, not proof of attention. Notifications, content and browsing URLs are not collected.

Permission and account/consent generation are checked around collection, upload and local commits. Signing out disables the previous account's collection. Queues never cross accounts. Revoking access stops collection; granting the permission again requires enabling sync again after the revocation is detected. Existing server history is retained.

## Server and displays

`POST /sync/android-usage` accepts bounded batches and echoes batch identity and count only after persistence and category-span rebuilding. `GET /sync/android-usage/status` reports persisted coverage by device. MCP equivalents are `sync_android_usage` and `get_android_usage_status`.

Native observations use a separate additive `android_usage_observations` table and `android_usage` provenance. They cannot make ActivityWatch appear connected. `GET /productivity/top-apps` and MCP `query_top_apps` retain the stable `name` and include optional `display_name` for native apps with a saved label.

Productivity projections feed the Usage page and Timeline screen-time track; categorized sessions also create category activities. Existing aggregate interval unions avoid counting overlapping time across devices/sources twice. App/category attribution can differ between native package identifiers and ActivityWatch labels; no automatic device equivalence or preferred-source policy is inferred.

The Usage page offers 7-day, 30-day, last-year and all-time views with separate daily screen-time and ranked app panels. Short views show daily bars; year/all-time views show monthly totals, with first/last months potentially partial and a keyboard-scrollable history panel. All time starts at the earliest active stored usage record across all sources, without a fixed year cutoff. It displays retained server history and does not recover events Android no longer retains. `GET /productivity/coverage` and MCP `get_productivity_coverage` expose the signed-in account’s earliest/latest active usage timestamps, or null bounds when empty. Long charts grow with their content; phone screens stack the panels. Saved Android app labels appear as readable names, with the stable package identifier available on hover. Apps without a saved label keep their original identifier, which wraps in full. Labels use the latest nonempty, nonretracted native observation in the same account, including observations outside the selected period. They do not merge app identities or change usage totals; existing history needs no reimport or APK update. Each Android device shows recorded coverage and last receipt separately below the charts. Per-app totals may overlap across devices and should not be added to infer total screen time.

## Manual ActivityWatch data

Use **ActivityWatch → Manual ActivityWatch data**, available on both ActivityWatch source pages and in the Android Usage tab's ActivityWatch section. Choose a JSON bucket export, preview, then add it. The supported ActivityWatch format is `{ "buckets": { "bucket-id": { "hostname": "device", "type": "currentwindow", "created": "...", "events": [{ "id": 1, "timestamp": "...", "duration": 1.25, "data": { "app": "Example" } }] } } }`.

Only app-usage buckets are imported. Unsupported buckets are reported; CSV/settings exports and missing device identity are rejected. Files up to 25 MiB are supported; export individual buckets for larger histories. Uploads use 500-event batches. An interrupted file can be submitted again: existing raw identities are skipped without replacement. Native usage is stored separately. Original timestamps, fractional durations, bucket/device/source IDs and event data are preserved. This additive import intentionally does not apply edits to events already present; automatic ActivityWatch reconciliation retains its existing behavior.

ActivityWatch export structure was checked against `aw-datastore/src/export.rs` in its Android 0.14.3 pinned server revision. The implementation uses public documented data formats and independently written parsing code; original project licensing and attribution remain unchanged.

## Validation boundaries

Synthetic Android unit tests and isolated PostgreSQL/REST tests do not establish physical Pixel permission, collection, background scheduling or signed update compatibility. Validate those separately before claiming a working phone installation.
