# Treatments, medications, and recovery

Aurboda stores medication, supplement, treatment, assessment, and recovery observations in dedicated normalized PostgreSQL tables. This feature is a personal record and analysis aid. It is not medical advice, clinical decision support, or evidence that one observation caused another.

## Data model

- **Substances** are mutable catalogue/configuration records. Each has a stable `analysis_key`, a default unit, optional dose/route defaults, status, tags, and an immutable version snapshot for every change.
- **Regimens and items** describe schedules and configured doses. Regimen changes also create immutable version snapshots.
- **Administration events** are facts. Each retains its own timestamp, scheduled timestamp, IANA timezone, dose, unit, route, status, source, and optional treatment/regimen links. Changing a substance or regimen default never changes a past event.
- **Treatment types and sessions** capture planned and completed recovery/treatment work. Many administration events and assessments can reference one session.
- **Questionnaire templates and questions** are editable and versioned. Every question version keeps an immutable definition snapshot, and assessment responses retain the exact question ID and version they answered.
- **Context events** capture observations that may help interpretation without asserting causality.

Administration, treatment, assessment, and context deletion is soft deletion. Administration corrections and voiding first write an immutable revision snapshot. Catalogue rows referenced by history are restricted from hard deletion.

## Scheduled versus actual

A regimen expresses intent, not exposure. The Today view evaluates recurrence rules in the requested local date and IANA timezone, but it never manufactures administration events. Partial stack confirmation records only the submitted items. Retry-safe confirmation derives a child idempotency key from the request key and item ID.

Administration statuses are:

- `taken`, `delayed`, and `partially_taken`: count as observed exposure and require a positive dose and unit.
- `skipped`, `unknown`, `canceled`, and `entered_in_error`: do not count as exposure.

## Analysis projections

Administration facts remain in their normalized table. For compatibility with existing charts and correlations, Aurboda recomputes derived local-day custom metrics after create, correction, and void:

- `pharmacology_<analysis_key>_taken`
- `pharmacology_<analysis_key>_event_count`
- `pharmacology_<analysis_key>_dose_<unit>`

Dose projections never combine different units. Routes remain on events; the Insights response warns when a substance has mixed routes. Numeric and Likert assessment answers are also written through to their question's stable custom metric. Corrections replace the prior projection rather than adding another point.

The Insights endpoint reports coverage, sample sizes, missing assessment days, possible duplicates, concurrent exposure days, projected metrics, and data-quality warnings. Its output is explicitly observational and does not claim causality.

## REST API

All routes require the normal authenticated per-user database context and are mounted under `/api/pharmacology`:

- `/substances`, `/regimens`, `/administrations`
- `/treatment-types`, `/treatments`
- `/questionnaires`, `/assessments`
- `/context-types`, `/context-events`
- `/today`, `/timeline`, `/insights`
- `/export` and `/export.csv`

Mutation routes use POST/PATCH/DELETE. Deletes archive catalogue/configuration records or soft-delete medical events. No route accepts a username or user ID.

## MCP tools

The MCP server exposes equivalent tools for substance and regimen management, daily planning and stack confirmation, administration logging/correction/voiding, treatment sessions, questionnaires and assessments, context events, the combined timeline, insights, and JSON export. Tool descriptions distinguish schedules from actual administrations and instruct clients to reuse idempotency keys when retrying writes.

## Export and backup

The JSON export includes all 16 domain tables, including substance/regimen versions, administration revisions, and immutable question definitions, so history can be reconstructed. The CSV export emits one tabular row per domain record with its complete JSON payload. The existing SQL dump automatically includes these tables and remains the authoritative whole-database backup.

Regimens support an optional approximate time and IANA timezone in `reminder.scheduled_local_time` and `reminder.timezone`. An item's `scheduled_local_time` overrides the common time. New regimens enable reminders with `minutes_before: [10]` and `minutes_after: [10]`; omitted legacy `minutes_after` uses `[10]`. Existing disabled reminder configurations stay disabled. Untimed items, paused or archived regimens, inactive substances and out-of-range dates do not notify. Elapsed-hour interval, as-needed and unscheduled rules do not send calendar-time reminders. Interval tracking is unchanged; occurrence-specific interval reminders need separate confirmation support.

The central minute scheduler raises `regimen_reminder` notifications, grouping items with the same occurrence and offset. Settings → Notifications → Reminders → **Regimen reminders** provides the standard in-app and push switches, both on by default. No custom reminder needs to be created. The bell, notification list, browser push and Android poller consume the same stored notifications and dated Treatments review link. Native delivery still depends on the installed app's polling schedule and permissions; these are approximate reminders, not exact alarms. Browser push requires the existing subscription and server push configuration.

Any recorded outcome (including skipped or unknown) suppresses that item's reminders; voided entries do not. Concurrent ticks use a per-user transaction lock and stable occurrence keys. A tick can catch a reminder up to five minutes late; longer downtime does not cause a backlog. An upcoming notification expires at the approximate time; a follow-up expires one hour after it is due. On the next tick, completed, disabled, rescheduled and expired reminders are marked read and withdrawn from pending push delivery. Push text is generic and does not include substance or regimen names. Recurrences use the saved timezone, falling back to the user's device timezone for older configurations; DST gaps move forward and repeated times use the first occurrence. Edit the timezone when changing the intended local schedule.

## First-time setup

1. Open **Treatments → Library → Add substance**.
2. Enter a display name, category, dose unit, and any useful default dose, formulation, route, tags, or notes. Mark frequently used as-needed entries as PRN favorites.
3. Repeat for each medication or supplement. Separate formulations that should remain analytically distinct.
4. Select **Add regimen**, name the stack, choose its recurrence rule, approximate regimen time and timezone, and add each substance with its configured dose, unit, route and optional item time override.
   The **Days taken** buttons are visible for daily and selected-weekday schedules. Choose individual days, **Weekdays only**, **Weekends only**, or **Every day**. Unselected days are planned off days and do not appear as missing doses in Today.
   To keep some items daily while others take weekends off, enable **Use different days or schedule for this item** on the relevant item and select its days. Separate regimen items can hold different doses or times on different days. Item schedules replace the regimen recurrence for that item; they remain subject to active/paused status and date bounds. You can also create separate named weekday and weekend regimens. Editing a schedule changes the plan without rewriting recorded administrations.
5. Save the regimen. It appears under **Treatments → Today** only on matching local dates; opening it does not record a dose.
6. When the stack is actually taken, open it, deselect or adjust exceptions, verify the administration time, and confirm. Only the selected items become administration events.

Signed-in **Home** also has a compact **Regimens** box for today's scheduled stacks. **Review** opens the same dated Treatments confirmation form; opening it does not record anything. Fully recorded stacks say **Recorded**, including skipped or unknown outcomes, and stacks with no active items say **Paused**. The box respects Treatments visibility and refreshes every minute and on browser return, including local date changes.

Use **Add PRN** for an as-needed administration, **Add context** for illness/travel/stress and similar observations, and **Journal → New session** for a treatment. New sessions initially select **Chamomile**, followed by **Meditation** in the type list. These are optional journaling examples, without seeded substances, doses, or follow-up schedules. Custom types follow, with **Ketamine** farther down and still available. If Chamomile is inactive or unavailable, the form requires an explicit type choice. All types remain editable in the Library; adding these defaults preserves existing type customizations and saved session facts. Ketamine retains its pre-session/post-session/next-day forms and 24/48/72/168-hour follow-up interval metadata.

On **Treatments → Today**, the Morning, Midday, and Evening check-ins each include an optional **Mood** rating from 0 to 10. **Customize**, above **Check in**, opens the editor for that check-in. You can edit prompts, rating bounds and labels, add questions, or disable questions. Mood ratings are stored as individual check-in answers by default.

Questionnaires are also managed in the Library. The editor supports all response types, individual question enable/disable, scale bounds and anchors, choice lists, stable analytics metric names, and question ordering. Saving an edit creates immutable definition snapshots so prior responses retain their original meaning.

## Viewing and analyzing results

- **Today** is the low-friction logging view.
- **Journal** combines administrations, treatments, assessments, and context events on one factual timeline.
- In **Today → Recent activity** or the **Journal** timeline, choose **Correct** next to an administration. **Whole regimen** corrects the actual time for entries recorded together. Switch to **Individual item** to edit one time, dose, unit, or route. PRN entries are corrected one at a time. A reason is optional and the original entries remain in correction history.
- If you selected the wrong regimen, choose **Mark as logged by mistake** for the whole confirmation. This clears the recorded outcomes while retaining their history. Open the intended regimen in **Today** and record its actual time and outcomes.
- **Insights** shows coverage, missingness, duplicate suspects, exposure counts, concurrent-exposure days, and available projected metrics. JSON and CSV exports are available there.
- Select a projected metric's **Chart** link to graph it in Aurboda. Select **Open Analyze** to compare it with sleep, HRV, activity, Health Connect, Garmin, CPAP, or other metrics that are actually present in the database.

Assessment metric names come from the questionnaire editor. Substance exposure metric names are derived from the substance's stable analysis key. These are observational inputs to Aurboda's existing charting and correlation tools, not estimates of neurotransmitter activity, treatment efficacy, or causality.

## Optional session check-ins

[Release-one check-in workflow](treatment-checkins.md) adds saved per-session plans, brief unscored observations, selected library questionnaires, optional bounded notifications, and honest late reflections. Session end and follow-up completion are separate. Existing sessions do not gain new obligations.

## Current limitations

- Regimen reminders remain separate from the optional session check-in notifications.
- Legacy follow-up interval metadata does not schedule notifications. New sessions use the explicit check-in plan described above.
- Treatments does not perform medication-interaction checking, pharmacokinetic modeling, dosing guidance, or automatic regimen changes.
- Its Insights view summarizes data quality and exposure coverage. Advanced adjusted models, automatic confounder control, and ranked causal claims are intentionally not generated; use Aurboda's existing Analyze tools for exploratory comparisons and interpret small or confounded samples cautiously.
- Chamomile, meditation, and other non-ketamine sessions offer optional **Session preparation**, **Session reflection**, and **Next-day reflection** text prompts. Ketamine sessions retain their dedicated questionnaires. New session plans explicitly select questionnaires; library items are no longer automatically shown as missing session work. Previously used questionnaires stay visible on their saved sessions, including legacy cross-type answers. Non-ketamine sessions mark substance records as optional. Existing questionnaire definitions and saved responses are preserved.

## Nutrition questionnaire ownership

Managed Simple Food questionnaires (daily nutrition, REAP-S, and nutrition/GI intake) are shown and answered on `/simple-food`. Treatments excludes these templates and their assessment rows from its check-in, library, and journal views; it does not remove their saved data. Old Treatments questionnaire links provide a link to Simple Food. General questionnaire controls accept both legacy string choices and structured value/label choices, preserving stable answer values and optional detail text.

### Reconciliation and navigation

Today flags only unrecorded items whose scheduled time has passed in the selected timezone, or items on an earlier date. Future dates and later scheduled items are not overdue. Items without a scheduled time remain pending throughout today; they need reconciliation on earlier dates. An unrecorded outcome is not proof of a missed dose.

Historical stack confirmation starts with a blank required actual date/time. Finishing a partially recorded stack excludes already recorded and paused items. The Treatments route scrolls as one document so its navigation tabs retain their full height even when the journal is long.

## Treatments correction verification — November 12, 2026

Private Foghouse deployment `81e4a93-treatments-20261112` fixes per-item overdue detection, requires an explicit actual time for historical stack confirmations, and prevents the Treatments tabs from shrinking. Unscheduled items on the current day remain pending without an overdue warning. Future dates and later scheduled times are not reconciliation items.

Validation: 22 backend pharmacology unit tests; 21 focused Treatments web tests; all 1,557 web tests; web typecheck and production build. An isolated release from development HEAD plus only the Treatments changes excluded concurrent unrelated work. Browser fixtures reproduced the old 9.6px tab height and verified the corrected 53.6px height at desktop and mobile sizes. Backend-wide typecheck remains blocked by the existing extensionless import in `apps/backend/src/schema/work.ts`.

Deployment used a derived image containing only the rebuilt web assets and pharmacology service, after validated database backups. Local and public status returned the release label; public JS/CSS matched the isolated build and the live service file matched its source hash. Prior image: `localhost/foghouse-aurboda:before-treatments-20261112`. The seven changed Treatments source/test/documentation files were synchronized into `source/` for future builds. No treatment records were altered by the fix.

## Follow-up timing and display audit — November 12, 2026

Historical PRN, assessment, and context forms now require explicit actual timestamps when opened for another selected day. Session edits clear removed timestamps and reject an end before its start; context entries reject reversed times. Today refreshes every minute and rolls its default date forward at midnight. Batch confirmations omit a shared scheduled timestamp when the selected items have differing schedules, rather than attaching the first item's schedule to every item.

Daily results use an exclusive next-midnight boundary. Confirmation state counts unique latest valid item outcomes, not duplicate records, and incomplete skipped/canceled stacks remain partial. Stack and item date bounds, paused items, and schedule overrides are respected in the returned daily plan. Upcoming sessions include only unstarted planned sessions and sort earliest first.

Insights retains usable date controls on loading/error, rejects empty/reversed date ranges without issuing a request, and offers retry. Long metric names wrap; units remain visible on mobile. All four tabs fit narrow screens.

Predeployment verification against the deployment source: 1,678 web tests passed, web typecheck passed, and all four views were exercised with isolated sample data at 1440×700 and 390×844. Browser checks covered clipping, page overflow, retained tab height, and date-range recovery. No stored treatment records were modified.

### Bedtime stacks after midnight

For items scheduled at 18:00 or later, an actual dose before 06:00 in the selected Treatments timezone completes the previous night's item. Exactly 06:00 belongs to the new day. Morning, daytime, and unscheduled items retain calendar-day completion, including within mixed stacks. The saved scheduled time identifies evening items when available; older entries without it use the item's configured time.

This changes completion display only: actual administration timestamps, journal history, exposure metrics, and exports retain the real time taken. The previous day's plan includes matching doses through the following morning, while the new day's evening stack remains unfinished. Existing records receive the same completion rule without rewriting them. The confirmation form explains the cutoff; no manual timestamp backdating is needed. Stacks need evening item times configured for this rule to apply.
