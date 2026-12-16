# Health Connect (Android App)

[Health Connect](https://developer.android.com/health-and-fitness/health-connect) is Android's unified health data API. The Aurboda Android app reads data from Health Connect and pushes it to the backend.

## Data Synced

### Metrics (time series)

| Health Connect Record           | Aurboda Metric                                        |
| ------------------------------- | ----------------------------------------------------- |
| HeartRateRecord                 | `heart_rate`                                          |
| HeartRateVariabilityRmssdRecord | `hrv_rmssd`                                           |
| RestingHeartRateRecord          | `resting_heart_rate`                                  |
| WeightRecord                    | `weight`                                              |
| BodyFatRecord                   | `body_fat`                                            |
| BoneMassRecord                  | `bone_mass`                                           |
| LeanBodyMassRecord              | `lean_body_mass`                                      |
| BodyWaterMassRecord             | `body_water_mass`                                     |
| HeightRecord                    | `height`                                              |
| BloodPressureRecord             | `blood_pressure_systolic`, `blood_pressure_diastolic` |
| BloodGlucoseRecord              | `blood_glucose`                                       |
| BodyTemperatureRecord           | `body_temperature`                                    |
| BasalBodyTemperatureRecord      | `basal_body_temperature`                              |
| OxygenSaturationRecord          | `spo2`                                                |
| RespiratoryRateRecord           | `respiratory_rate`                                    |
| Vo2MaxRecord                    | `vo2_max`                                             |
| BasalMetabolicRateRecord        | `calories_basal`                                      |
| SpeedRecord                     | `speed` (m/s, from exercise samples)                  |
| PowerRecord                     | `power` (watts, from exercise samples)                |

### Cumulative Metrics (daily aggregates)

These metrics use Health Connect's built-in deduplication to avoid double-counting across sources (e.g., Fitbit + phone sensor):

| Health Connect Record      | Aurboda Metric    |
| -------------------------- | ----------------- |
| StepsRecord                | `steps`           |
| DistanceRecord             | `distance`        |
| FloorsClimbedRecord        | `floors_climbed`  |
| ActiveCaloriesBurnedRecord | `calories_active` |
| TotalCaloriesBurnedRecord  | `calories_total`  |

These are sent as daily aggregates (one value per day) rather than raw records. Each aggregate
carries the phone's IANA timezone, and the backend stores it at that zone's local midnight, so a
day's total lands on the phone's local day rather than the UTC one (UTC midnight when the timezone
is missing or invalid).

### Activities

| Health Connect Record    | Aurboda Activity Type                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------- |
| ExerciseSessionRecord    | `exercise` (with exercise type, title, notes, GPS route)                                                      |
| MindfulnessSessionRecord | `meditation` (with title, session type and notes; merged with an overlapping Garmin meditation at query time) |
| SleepSessionRecord       | `sleep` (with sleep stage breakdowns)                                                                         |

An exercise session is stored under the activity type of its Health Connect exercise type
(`running`, `strength_training`, `yoga`, ...); the other-workout type stays the generic
`exercise`. Current Health Connect has single lifts (bench press, squat, plank, ...) only as
exercise **segment** types inside a session. Early versions also had them as session types; a
session that still arrives with one of those numbers is stored as a `strength_training` session with
the lift as its one set (see [Single lifts are exercises, not
types](features/activity-types.md#single-lifts-are-exercises-not-types)). Segments are kept in the
session's data but not read as sets yet.

Mindfulness sessions (written by apps such as Waking Up) are read only when Health Connect reports
`FEATURE_MINDFULNESS_SESSION` available; older Health Connect versions do not have the record type, so the
app neither requests the permission nor reads it there. Every mindfulness session type becomes a `meditation`
activity, with the raw `mindfulnessSessionType` integer kept in the activity's `data`.

## Admin Setup

No server-side configuration is needed. The Android app communicates directly with the backend API using the user's auth token.

## User Setup

### 1. Install the App

Build from source or install from releases. The app requires Android with Health Connect support.

### 2. Log In

On first launch, enter the **Server URL** (e.g., `https://aurboda.net`) and authenticate with either:

- **Username + password** -- the same credentials you use on the web, or
- **Passkey** -- via Android's Credential Manager (works with Google Password Manager, 1Password, etc.; requires a passkey previously registered for your account on the web).

The resulting auth token is stored encrypted on-device using Android EncryptedSharedPreferences.

### 3. Grant Permissions

The app requests read access to ~40 Health Connect data types. Grant all permissions for full data collection.

### 4. Initial Sync

After granting permissions, the app automatically fetches the last 7 days of data and generates a change tracking token for future incremental syncs.

### 5. Enable Background Sync (Recommended)

Toggle **Background Sync** in the app. This schedules automatic syncs every 15 minutes (Android WorkManager minimum interval).

The app may prompt you to disable battery optimization for reliable background syncing.

## How Sync Works

### Incremental Sync (Background)

The app uses Health Connect's **Changes API** with token-based tracking:

1. On first sync: fetch 7 days of data, get initial change token
2. On subsequent syncs: changes first. The token gets only new/updated/deleted records, page by
   page, and each page is uploaded before its next token is saved, so nothing is lost
3. Daily totals second, for the days the changes touched: one `aggregate` call per local day that
   an upserted steps, distance, floors or calories record falls on (a record spanning midnight
   touches both days), within the last 7 days. Records Aurboda wrote itself count here too, though
   they are not uploaded again as raw records
4. All 7 days are re-read instead on the first run of a local day, after the phone's time zone
   changed, when the changes contain a deletion, after a new token, and on **Sync Now**
5. An expired token is dropped; the next sync in the app starts over with the first-sync read

### Data Flow

1. App reads records from Health Connect
2. Cumulative metrics (steps, distance, etc.) are sent as deduplicated **daily aggregates** to `POST /api/sync/daily-aggregates`
3. All other records are sent as raw data to `POST /api/sync/{recordType}` (e.g., `/api/sync/HeartRateRecord`)
4. Deleted records are reported to `POST /api/sync/deletions`
5. Backend processes each record: stores raw JSON, extracts metrics to time series, creates activities for exercise/sleep

### Source identity

Some apps that write to Health Connect are also synced directly by Aurboda, and their records carry the app's own id in `metadata.clientRecordId`. Rather than storing such a session as a `health_connect` activity and letting the provider sync add a second row, the backend stores it **as the provider's activity** ([#1080](https://github.com/fiddur/aurboda/issues/1080)):

| Record                | `metadata.dataOrigin`                   | `metadata.clientRecordId`  | Stored as                                                                              |
| --------------------- | --------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------- |
| ExerciseSessionRecord | `com.liteup.getgains` (Gravl)           | `gravl-session-<uuid>`     | `source = 'gravl'`, `external_id = 'gravl-workout-<uuid>'`                             |
| ExerciseSessionRecord | `com.garmin.android.apps.connectmobile` | Garmin `activityId`        | `source = 'garmin'`, `external_id = 'garmin-activity-<id>'`, `data.garmin_activity_id` |
| SleepSessionRecord    | `com.garmin.android.apps.connectmobile` | epoch ms of local midnight | `source = 'garmin'`, `external_id = 'garmin-sleep-<YYYY-MM-DD>'`                       |
| anything else         |                                         |                            | `source = 'health_connect'` (unchanged)                                                |

The Garmin sleep date comes from the client record id plus the session's zone offset, rounded to the nearest midnight. The Android app sends Health Connect's `startZoneOffset` with each sleep session (`+13:00`, `Z`), which places any zone, including those beyond +12h (New Zealand summer time, Apia, Kiritimati). Uploads from older app versions carry no `startZoneOffset`, so the offset falls back to the one in the record's `startTime`, which the app sends in UTC (`Z`): rounding the local-midnight id then recovers the right date for any zone within ±12h (plain truncation filed every night east of UTC one day early). A one-off startup repair (`repair_garmin_sleep_stages_v1`) moved payloads stored under the old rule to their own night; a second one (`repair_garmin_sleep_times_v1`) put back the `start_time`/`end_time` those misfiled uploads had overwritten with the neighbouring night's (from the stored Garmin `dailySleepDTO`, which Garmin keys by its own calendar date, and only where there is none from the row's own payload, since a payload sent without `startZoneOffset` beyond +12h sits on the previous night's row) and moved each `health_connect` synced note to the one other night it overlaps, leaving it in place when that is ambiguous, dropping a stale copy where that night already had its note, and logs how many rows and notes it changed per user. If the id cannot be read that way the record is stored as a plain `health_connect` row, still merged with the scraper's `garmin` row at query time.

The provider's own sync then upserts onto the **same row** (`ON CONFLICT (source, external_id)`) and enriches it: Gravl adds the sets, Garmin adds distance/calories/HR and the per-second detail. Rows written before this existed (no `external_id`) are claimed rather than duplicated: a `garmin` row with the same `garmin_activity_id`, a `health_connect` row with the same client record, or one at the same type and start time.

Each recognised session also enqueues a **source enrichment** job so the provider is asked for that session right away instead of at the next poll (one minute delay, retried with backoff; Garmin jobs collapse to one sync per kind per user). A Garmin activity job also retries while Garmin has not served the activity's detail yet (the row has no `data.detail_synced`), and a detail that lands later refreshes any existing share of the activity (see [Garmin](./garmin.md#auto-sync)). Health Connect deletions only remove `health_connect` rows, and a deleted session takes its notes with it (the synced note and any comments and replies on it); a re-sourced row belongs to its provider and stays — though the provider itself can still drop it: Gravl removes its copy of a session its API reports as `External`, a round-trip of another app's session (see [Gravl](./gravl.md#what-is-deliberately-not-imported)). Nothing is merged or deleted retroactively — pairs that existed before are still hidden by the query-time cross-source merge.

### Activity notes

`ExerciseSessionRecord.notes` (and the same field on sleep and mindfulness records) are not kept on the activity row itself. They are persisted as rows in the `notes` table with `source = 'health_connect'`, anchored to the activity's id. This means:

- The same `notes` table also holds user-typed text and synced notes from other sources (Oura, etc.). Each row's `source` column distinguishes them — user-authored rows have `source IS NULL`.
- Outbound HC sync (aurboda activity → Health Connect) waits for an activity whose data has `in_progress: true` (a [live strength session](features/strength-logging.md#live-sessions)): nothing is queued until the update that finishes it, except the delete of the old type's record when a type change hits an activity that was synced before it was set back in progress.
- Outbound HC sync (aurboda activity → Health Connect) only serializes user-authored notes into the HC record's `notes` field, joined with newlines. HC-sourced notes are deliberately skipped so a round-tripped record doesn't echo its own note back as "user input".
- Re-syncing an HC record is idempotent: the same `(entity_id, source='health_connect')` row is upserted, not duplicated.
- An empty `notes` value, or the literal string `"null"` (which Waking Up writes for a session without notes), is not stored as a note.

### Chunking

HeartRateRecord data (which can contain thousands of samples) is sent in chunks of 10 records per request to avoid HTTP 413 errors.

### Scheduling

| Mode                  | Interval         | Conditions                                               |
| --------------------- | ---------------- | -------------------------------------------------------- |
| Background            | Every 15 minutes | Requires network connection                              |
| Foreground (app open) | Every 60 seconds | Background sync enabled, while the Sync tab is on screen |
| Manual                | On demand        | **Sync Now** button                                      |

### Rate limits and the request budget

Health Connect limits how often an app may call it. Every `getChanges`, `getChangesToken`,
`readRecords` and `aggregate` call costs one request, and a refused call costs nothing. The
platform's defaults (they refill continuously):

| Calls                | Per 15 minutes | Per 24 hours |
| -------------------- | -------------- | ------------ |
| Reads, app in front  | 2000           | 16000        |
| Reads, in background | 1000           | 8000         |
| Writes               | 1000           | 8000         |

What a run costs:

- Nothing new: 1 read (`getChanges`).
- New records: 1 read per page of changes, plus 1 per local day they touched.
- The first run of a day, a deletion, a time-zone change or **Sync Now**: 1 + 7 reads.

When Health Connect refuses a read for the limit, the app pauses its Health Connect reads instead
of failing the run: no further read in that run, the token stays where the last uploaded page left
it, and the rest of the run (queued uploads, write-back, ActivityWatch) goes on. The Sync tab shows
"Health Connect's request limit is reached. Next try at HH:mm." The pause lasts 2 minutes, then
4, 8, 16 and at most 30 for each further refusal, and ends with the first read that succeeds.
Automatic runs (the 15-minute job, the 60-second loop and opening the app) skip their Health
Connect reads during a pause; **Sync Now** tries anyway. A background run that paused reports
"paused, Health Connect limit" and counts as a success, so WorkManager keeps its 15-minute
schedule.

The Sync card counts the app's Health Connect requests per local day, for instance
"Health Connect requests today: 14 (9 in background)".

Local sleep reconciliation preserves HC application identity from `metadata.dataOrigin`. Plain sleep sessions receive a stable `hc-sleep-<metadata.id>` external identity; existing rows are adopted in place on resync. Sleep transport revisions and deletion evidence are retained separately. See [Sleep reconciliation](features/sleep.md#source-aware-reconciliation-local-extension).

The local integration serializes foreground and background incremental runs.
Affected cumulative dates are saved durably before advancing a changes token,
and cleared only after their totals upload succeeds. Interrupted runs resume
those dates even if a date has aged out of the usual seven-day window.
