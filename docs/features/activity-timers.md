# Activity timers

A timer logs an activity as it happens: start it when you begin, stop it when you are done, and the
activity gets both times without typing either. Timers are started and stopped from the web, the REST API and MCP, and a timer started in one
place can be stopped in any other.

## What a running activity is

A running activity is an ordinary activity with no `end_time` and `in_progress: true` in its
`data`. It is the same marker a [live strength session](strength-logging.md#live-sessions) uses, so
those sessions are timers too and show among the running ones.

- **Start** adds the activity running, from now (or from a given `start_time`).
- **Stop** sets `end_time` to now (or to a given `end_time`, never before the start), merges any
  `data` sent with it, and sets `in_progress` to `false`. Stopping an activity that is already stopped
  answers it unchanged, so a retried stop is harmless. Stopping a point-in-time activity (no end and
  no `in_progress`) is refused with 409 `not_running`.
- **Discard** deletes the activity, the same as deleting any activity (it can be restored).
- **The running list** holds every live activity with no end and `in_progress: true`, whatever its
  start, newest first, at most 50.

### Safe retries with a client-chosen id

Starting a timer, and adding any activity, takes an optional `id`: a UUID the client chooses. The web sound player makes one when you tap, so a start sent again after a lost answer cannot add a second
activity:

- if an activity with that id exists, it is answered unchanged;
- if it was deleted (discarded elsewhere), the request is refused with 409 `activity_deleted`, and
  the client drops its timer;
- otherwise the activity is added under that id.

### What a running activity is left out of

- **Health Connect**: nothing is written while it runs; stopping it queues the normal write (see
  [Health Connect](../health-connect.md)).
- **Merging**: it is not merged with an overlapping activity another source delivers until it is
  stopped.
- **Auto-share** does not share it while it has no end; once it is stopped, the rules apply to it as
  to any activity.
- **Charts and trends** count an activity with no end as one hour, as for any other open activity.

## On the web

- **Running strip.** The dashboard and the [timeline](timeline.md) show the running activities at the
  top: each with its type's icon and name, its title, a time that ticks every second and "since
  HH:MM" (with the day when it started on another one). **Stop** stops it; **Discard** deletes it,
  asking first once it has run for more than 30 minutes. A live strength session gets **Continue**,
  to its live page, instead. The name opens the activity. The strip refreshes every minute and when
  the window regains focus, and is not shown when nothing runs.
- **Dashboard card.** The [Activity timers card](dashboard.md#activity-timers) puts one to four
  types on a dashboard, each a tile with a play button, Stop and Discard, "Today 12 min", the same
  30-second mis-tap rule, an optional one-tap log and an optional jump to the activity after a stop. The
  Android Home tab embeds the dashboard, so the card works there too. Visitors never see it.
- **Start timer.** On the Add page, the activity form has **Start timer** next to **Add Activity**,
  once a type is chosen. It starts the type now with the form's title, notes and fields,
  ignoring its times.
- **Activity page.** A running activity's page shows "Running since HH:MM", the ticking time,
  **Stop** and **Discard** (a live strength session keeps its **Continue** banner instead).
- **Timeline.** A running activity is drawn up to now, growing each minute, and its tooltip ends in
  "now (running)", instead of a one-hour bar or a point.

## Timers with sounds

A timer with sounds is a count-in, a start sound, interval bells, a length with an end sound, and
what happens at the length: a 12-minute sit with a 10-second count-in, a gong to start, a gong every
2 minutes and a triple bell at 12 minutes, then stop. Starting one starts the type's activity timer
when the start sound plays.

### Where they are set

Timers belong to the **activity type**: the **Timers** section of the type's page
(`/activity-type/<name>`) lists them with **Start**, **Edit** and **Delete**, and **Add a timer**
opens the editor. A type holds at most 5. There is no timers page and no menu entry. The editor
has:

- **Name** (optional; without one the timer is shown by its summary, e.g. "12 min · gong every 2 min").
- **Count-in** in seconds (0 to 300), and **tick the last 3 s**.
- **Start sound**, **Interval bell** (none, or every 10 s, 15 s, 30 s, 1, 2, 3, 5 or 10 min) with its
  sound, and **End sound**: each a sound (bell, gong, singing bowl, chime, wood block or beep, or
  none), struck 1 to 5 times, with a button that plays it.
- **Length** in minutes and seconds, or none.
- **At the length**: **Stop and log** or **Keep counting** (a timer with no length can only keep
  counting).
- **Vibrate** with each sound, where the device can.

A timer is started from its type's page, from the Add page (with **Start timer** and a type that
has timers, chips offer **No timer** and each timer; the default is No timer, and the form's title,
notes and fields go with the activity), and from a tile of the
[Activity timers card](dashboard.md#activity-timers) set to run it.

### What it logs

- **The count-in is not logged.** The activity starts, with `start_time` the start sound, when the
  start sound plays; cancelling during the count-in logs nothing.
- **Stop and log** stops the activity at exactly start + length. A stop before then logs what was
  done.
- **Keep counting** rings the end sound at the length and runs on until stopped; the time past the
  length is shown as "+0:12 over".
- **The server stops it too.** A timer that stops at its length is stopped by the server once
  start + length has passed, ending at start + length, so a phone or tab that went away still leaves
  a 12-minute activity. The 5-minute reminder tick does this.
- **The activity carries the timer** in its `data`, written by the server on start: `timer_id`,
  `planned_length_s` (when the timer has a length) and `stops_at_length`. So the running strip, the
  activity page and the card show "4:12 of 12:00", "+0:12 over" and the next bell, also for a timer
  started on another device.

### Playing the sounds

The sounds are short recordings under CC0, shipped with the web app in `apps/web/public/sounds/timer/`
(see its `CREDITS.md`). A page schedules every cue of a run on the Web Audio clock at the start, so a
throttled background tab still rings on time, and keeps the screen awake while the run plays. One run
plays at a time on a page.

- **Keep the page open.** A phone browser may still stop the sounds when the screen locks.
- **After a reload**, a running timer shows "Sounds paused · Resume" on its row of the running strip,
  on the card's tile and on its type's page; Resume (a tap, which a browser needs before it plays sound)
  plays the cues still ahead.
- **Stopping or discarding** the activity on the page, from the player, the running strip, the card or
  the activity page, silences its sounds.

## API

| REST                           | MCP                       | What it does                                                                                               |
| ------------------------------ | ------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `POST /activities/start`       | `start_activity`          | Start a timer; `activity_type`, and optionally `id`, `start_time`, `title`, `notes`, `data` and `timer_id` |
| `POST /activities/{id}/stop`   | `stop_activity`           | Stop it; optionally `end_time` and `data`                                                                  |
| `DELETE /activities/{id}`      | `delete_activity`         | Discard it                                                                                                 |
| `GET /activities/running`      | `list_running_activities` | The running activities                                                                                     |
| `POST /activities`             | `add_activity`            | Add any activity; the optional `id` makes it safe to retry                                                 |
| `PATCH /activity-types/{name}` | `update_activity_type`    | `timers` replaces the type's timers with sounds; `GET /activity-types` answers each type with them         |

`POST /activities/start` answers like `POST /activities`, and `POST /activities/{id}/stop` like
`PATCH /activities/{id}`. A refusal for the activity's state is a 409 with `error_code`
`activity_deleted` or `not_running`; a stop of an unknown or deleted activity is a 404. A `timer_id`
the type does not have is refused with 400.

A timer (`Timer` in the OpenAPI document) is `id`, an optional `name`, `count_in_s`,
`count_in_ticks`, `start_sound`, `bells` (at most 10, each with `every_s` or `at_s` and a `sound`),
`length_s` (or null), `at_length` (`stop` or `keep_going`; `stop` needs a length), `end_sound` and
`vibrate`; a sound is `{ sound, strikes }`. `PATCH /activity-types/{name}` takes the whole list:
keep the `id` of each timer kept, so a card that chose it keeps it; a timer without one gets a new id.
