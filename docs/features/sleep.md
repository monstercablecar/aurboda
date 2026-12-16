# Sleep Analysis

Aurboda provides dedicated sleep tracking and analysis. The Sleep page shows your sleep quality trends over configurable periods, while the sleep detail view gives you a full breakdown of individual sessions including a hypnogram, Oura scores, and HR/HRV overlays.

## The Sleep Page

The page at `/sleep` shows your sleep quality and sleep debt over a selectable period (7, 14, 30, 60, or 90 days).

### Overview Stats

Four cards at the top show key metrics with trend arrows comparing to the previous period, coloured green when the change is better and red when it is worse (see [Trend direction](dashboard.md#trend-direction)):

- **Sleep Score** -- Overall quality (from Oura), averaged over the period.
- **Duration** -- Average hours of actual sleep per completed sleep session (excluding awake time).
- **Efficiency** -- Time asleep vs. time in bed (percentage).
- **Latency** -- Oura's latency score: how quickly you fell asleep (a score, higher is better).

### Sleep Score Trend

A line chart showing your nightly sleep score over time with a dashed average line. The chart uses a blue gradient fill and shows individual data points.

### Sleep Duration Bars

A bar chart showing hours of sleep per night, color-coded:

- **Green** (7-9 hours) -- reference range, highlighted as a target zone band.
- **Yellow** (6-7 or 9+ hours) -- caution range.
- **Red** (under 6 hours) -- insufficient sleep.

A dashed average line shows your overall average.

### Sleep Debt

The sleep you owe against your sleep need -- see [Sleep debt](#sleep-debt) below. The section shows the debt after the last night of the period, its severity, your sleep need, and a bar per date colored by severity, with a dashed line at one night's need. A faded bar is a date with no night recorded.

### Sleep Components

Five Oura sleep sub-scores (when available): Total Score, Deep Sleep, REM Sleep, Restfulness, and Timing. Each shows the period average with a trend percentage.

## Sleep Detail View

Clicking a sleep session (from the Timeline, Data Browser, or elsewhere) opens a detailed view showing:

### Hypnogram

A colored chart showing your progression through sleep stages over the night:

- **Awake** (amber, top)
- **REM** (purple)
- **Light** (light blue)
- **Deep** (indigo, bottom)

Heart rate (red), HRV (teal), stress and Body Battery can be overlaid on the hypnogram. Each stage is also drawn as a faint band of its colour across the chart's full height, so every metric can be read against the stage it happened in. Hovering shows exact values at any point in time.

A sleep or a nap has no HR Zones section: a night is almost all rest, which says nothing.

### Sleep Metrics

When connected to Oura: Sleep Score, Efficiency, Restfulness, Deep Score, and REM Score displayed as metric cards.

Time fields show "In Bed" (total time in bed), "Asleep" (actual sleep time excluding awake periods), and average HRV during the session.

### Additional Context

- **Music** playing during the session (via Last.fm).
- **Sleep location** -- the place where you slept, determined by finding the location visit with the longest overlap during the sleep window.
- **Source records** -- if the sleep was merged from multiple sources (e.g., Oura + Health Connect), shows each source with links.
- **Notes** -- attach comments to any sleep session.

## Primary vs. Evening Sleep

The daily summary distinguishes two sleep slots:

- **Primary sleep**: The session you woke up from on a given date. This is the session Oura's sleep score evaluates.
- **Evening sleep**: The session that started in the evening and continues into the next day.

Sleep dates use the **wake-up convention**: a session starting at 11pm on March 7 and ending at 7am on March 8 has a sleep date of March 8.

## Sleep Debt

Sleep debt is judged against a sleep need **you set**: `sleep_need_minutes` in your settings (Settings → Sleep on the web, entered in hours; `update_user_settings` over MCP; `PATCH /api/user/settings`). It defaults to 480 minutes (8 hours) and takes 180–720; null resets it to the default.

Each date, in your timezone, moves the debt by one step of an exponential-decay model:

```
debt = max(0, debt × 0.85 + need − slept)
```

- **slept** is the total sleep of the `sleep` sessions that end on that date, counted as the Sleep page counts them (asleep time from the stages or Oura's total when known, else time in bed), from whatever source delivered the session; overlapping sessions from several sources count once.
- **Naps** (the `nap` activity type and its subtypes) longer than 20 minutes add half their length to the date they end on. A nap on a date without a night does not count.
- **A date with no night recorded** only decays the debt (× 0.85); it is not counted as a night without sleep. **Today** without a night yet keeps yesterday's debt unchanged, without the decay, since its night may simply not have synced; this holds for the Sleep page, the API, the daily summary and the widget.
- 15 % of the debt fades every day, and the debt never goes below zero: sleep cannot be banked.

**Severity** is the debt as a share of one night's need: **none** under 10 %, **mild** under 50 %, **moderate** under 100 %, **severe** from one full night.

The debt is **computed on request, not stored**: the series starts four weeks before the asked range from no debt, so the decay has settled by the first date shown. A changed sleep need or a session that arrives late simply gives a new series, and history is always judged against the current sleep need.

Where it shows:

- The **Sleep page** (above).
- The **Sleep debt** dashboard widget ([Dashboard](./dashboard.md#sleep-debt)).
- The **daily summary** (`get_daily_summary`, `GET /api/daily-summary`) as `sleep_debt`: the debt after that date's night, null when no night was recorded in the four weeks up to it.
- `GET /api/sleep-debt?start=YYYY-MM-DD&end=YYYY-MM-DD&tz=…` and the MCP tool `get_sleep_debt`, which return `sleep_need_minutes`, the `debt_minutes` and `severity` after the last date, and one entry per date (`date`, `debt_minutes`, `severity`, `slept_minutes`, null for a date without a night). Both dates are optional: the range defaults to the two weeks up to today, and may span at most 366 days.

## What Data It Needs

| Feature                     | Data source                                      |
| --------------------------- | ------------------------------------------------ |
| Sleep sessions              | Oura, Garmin, or Health Connect                  |
| Sleep stages (hypnogram)    | Health Connect (via Oura/Garmin or watch)        |
| Sleep scores and components | Oura (primary source), Garmin (sleep score only) |
| HR/HRV during sleep         | Oura, Garmin, or Health Connect                  |
| Sleep location              | OwnTracks or Home Assistant                      |

The Sleep page works with any sleep source, but Oura provides the richest data (scores, sub-components, stages).

## Known Limitations

- Sleep components (deep, REM, restfulness, timing) are **Oura-specific**. They don't appear for Garmin-only or Health Connect-only users.
- The **sleep need** is the one you set; Aurboda does not estimate it from your recovery data. Sleep debt does not look at sleep stages (no separate deep or REM debt).
- Sleep duration uses the calculated "asleep" time when available (excluding awake periods). When stage data is missing, a reported vendor asleep total may be used; otherwise estimated sleep is unknown. Time in bed is shown separately.
- There is no sleep **timing consistency** analysis (e.g., tracking bedtime regularity over time), though the Oura "Timing" sub-score partially covers this.

## Sleep workspace and naps

Sleep is available in the main web navigation and Android More menu (embedded `/sleep`). It reuses the existing activity, metric and note APIs; the source reconciliation extension adds a per-user revision history table. Local/public server updates serve the same web page. Android menu changes require an updated Android app.

The workspace includes responsive score/duration charts, links to CPAP, Timeline and data sources, and a session history with links to stages, source records, notes and corrections. A single score/session can be charted. Periods include today and the preceding N−1 local calendar days; sleep sessions are assigned to their wake-up day. Incomplete sessions have no calculated duration. Actual asleep time takes precedence over session length when supplied by the API. Duration averages are per completed sleep session, not a count of nights or a sleep-debt estimate. Missing days are not zero sleep.

Imported and manually recorded `nap` activities appear separately from overnight sleep. Short sessions are not automatically reclassified as naps. **Log a nap** accepts local start/end times; 10/20/30/60-minute shortcuts fill a nap ending now. The form rejects invalid, reversed, future or over-24-hour intervals and checks existing sleep/nap records for overlap before saving. This client check helps avoid duplicates but cannot prevent a concurrent import or another client writing the same period. A successful manual entry is a normal nap activity and remains editable in its detail page.

**Optional sleep check-in** lets you select a session, describe how rested you feel, record awakenings, and add optional context. At least one answer or note is needed to save. Answers are stored as an ordinary comment on that session, viewable/editable in its notes; they do not modify imported device scores or act as a clinical questionnaire. These comments follow existing activity-note access and export rules. No separate questionnaire database or local persistent draft is created.

A failed save preserves the form and displays an error. Session changes discard the page state using the existing session boundary; awaited save continuations are fenced against account changes. Period fetch failures have an explicit retry control.

## Source-aware reconciliation (local extension)

Sleep and nap observations are interpreted together at read time. Original activity rows, Health Connect metadata, timestamps, raw records, and manual override links remain separate. `Settings > Data Sources > Sleep interpretation` supports an ordered primary/fallback list, automatic selection, exclusions, and a disagreement threshold. Automatic uses the stable source key order; it makes no accuracy ranking. Manual entries and explicit corrections take precedence. All preferences are stored in the owning user's database and included in database exports.

The reconciler selects complete sessions in source order. An overlapping lower-priority observation is withheld in full, including its uncovered tails: those tails may be an algorithm disagreement rather than additional sleep. Wholly separate blocks and naps can be supplied by fallback sources. Adjacent sessions do not merge just because their dates match. This intentionally conservative policy does not perform sensor fusion. Provider external IDs or Health Connect record IDs establish transport identity; timestamp resemblance alone does not.

Valid stages are clipped to the selected session. Duplicate intervals count once. Awake/out-of-bed takes precedence over contradictory asleep classifications within that observation; contradictory sleep stages become generic asleep with uncertain stage. Gaps remain unclassified. Stage totals, session span, known zero sleep and unknown sleep are distinct. A manual entry without stages is a user-reported duration, not a device measurement. Display rounding does not change stored timestamps.

The comparison panel lists individual estimates, original-record/correction links, inclusion decisions, awake/unknown intervals and stage timelines. The configurable threshold (default 30 minutes) flags differences in reported asleep duration or either session boundary. It never establishes duplicate identity or a confidence score. Use the existing activity editor for persistent manual corrections; resync cannot replace an override.

REST `GET /sleep/comparison?start=...&end=...` and MCP `compare_sleep_sources` call the same service. Existing activity and raw-record diagnostics remain available. Sleep/nap activity queries, daily summaries, sleep debt, sleep duration charts/trends/goals and continuous activity-duration correlations use the shared interpretation. Sleep debt retains its documented nap-credit formula; it is not a raw sleep-duration total. Sleep trend missing dates are skipped rather than interpreted as no sleep. Charts attribute sleep to the end date in the requested timezone. Vendor sleep/recovery scores remain vendor measurements and are not reconciled or averaged into a new score.

Sleep revisions are captured in `sleep_record_revisions`, including changed payloads and Health Connect deletion evidence, from installation onward. Earlier overwritten revisions cannot be recovered. Plain Health Connect sleep rows adopt stable record IDs on their next sync, preserving their UUID and override links. Deletion soft-deletes the matching HC identity rather than another app's same-time session. Garmin provider identity mappings are reused; direct Garmin sleep is retained when its downstream HC copy arrives. Unrecognized Garmin identifiers remain competing observations rather than falsely asserted transport duplicates.

### Other metrics

This change deliberately does not generalize sleep interval rules to other physiological quantities:

| Metric             | Required semantics before extending reconciliation                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Steps / calories   | Nonoverlapping interval totals and aggregate provenance; never add competing cumulative totals                      |
| Heart rate         | Independent sensor observations, sampling density and time-weighted aggregation; timestamp equality is not identity |
| HRV                | Preserve method (e.g. RMSSD), window, units and measurement context                                                 |
| SpO2 / respiration | Preserve spot versus overnight samples and device context                                                           |
| Exercise           | Reuse provider identity and manual overrides; do not infer identical sessions solely from overlap                   |
| Weight             | Preserve independent readings and units; use explicit device record identity for retransmissions                    |
| Recovery scores    | Vendor-specific scales and algorithms remain separate                                                               |

The existing time-series pipeline already distinguishes cumulative aggregate sources and uses time-weighted heart-rate queries, but ordinary HC scalar samples still share a generic source key. Extending those semantics requires a separate metric-specific change.
