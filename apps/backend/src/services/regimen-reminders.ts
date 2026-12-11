import type { AdministrationEvent, Regimen, ScheduleRule } from '@aurboda/api-spec'

import { withUserTransaction } from '../db/connection.ts'
import * as notifications from '../db/notifications.ts'
import * as pharmacology from '../db/pharmacology.ts'
import { createNotifier } from './notifications.ts'
import { completionDate, dueItems } from './pharmacology.ts'
import { getUserTimezone } from './settings.ts'

const MINUTE = 60_000
const GRACE = 5 * MINUTE

type Occurrence = {
  key: string
  regimen_id: string
  date: string
  timezone: string
  scheduled_at: string
  due_at: number
  expires_at: number
  item_ids: string[]
  offset: number
}

const reminderTargets = (
  rule: ScheduleRule,
  date: string,
  time: string | null | undefined,
  timezone: string,
): number[] => {
  if (rule.type !== 'interval') {
    return time
      ? [
          Number(
            Temporal.PlainDate.from(date)
              .toPlainDateTime(Temporal.PlainTime.from(time))
              .toZonedDateTime(timezone, { disambiguation: 'compatible' }).epochMilliseconds,
          ),
        ]
      : []
  }
  return []
}

const reminderOffsets = (regimen: Regimen): Set<number> =>
  new Set([
    ...regimen.reminder.minutes_before.map((minutes) => -minutes),
    ...(regimen.reminder.minutes_after ?? [10]),
  ])

export const regimenReminderOccurrences = (
  regimens: Regimen[],
  fallbackTimezone: string,
  now: Date,
): Occurrence[] => {
  const groups = new Map<string, Occurrence>()
  for (const regimen of regimens) {
    if (regimen.status !== 'active' || !regimen.reminder.enabled) continue
    const timezone = regimen.reminder.timezone ?? fallbackTimezone
    const offsets = reminderOffsets(regimen)
    for (const offset of offsets) {
      const near = Temporal.Instant.fromEpochMilliseconds(now.getTime() - offset * MINUTE)
        .toZonedDateTimeISO(timezone)
        .toPlainDate()
      const candidates = [-1, 0, 1].flatMap((days) => {
        const date = near.add({ days }).toString()
        return dueItems(regimen, date, timezone).map((item) => ({ date, item }))
      })
      for (const { date, item } of candidates) {
        if (item.substance.status !== 'active') continue
        const rule = item.schedule_override ?? regimen.schedule
        const time = item.scheduled_local_time ?? regimen.reminder.scheduled_local_time
        const targets = reminderTargets(rule, date, time, timezone)
        for (const target of targets) {
          const due = target + offset * MINUTE
          const expires = offset < 0 ? target : due + 60 * MINUTE
          if (now.getTime() < due || now.getTime() >= expires) continue
          const scheduled = new Date(target).toISOString()
          const key = `regimen:${regimen.id}:${scheduled}:${offset}`
          const occurrence = groups.get(key) ?? {
            key,
            regimen_id: regimen.id,
            date,
            timezone,
            scheduled_at: scheduled,
            due_at: due,
            expires_at: expires,
            item_ids: [],
            offset,
          }
          occurrence.item_ids.push(item.id)
          groups.set(key, occurrence)
        }
      }
    }
  }
  return [...groups.values()]
}

export const unrecordedRegimenItems = (
  occurrence: Occurrence,
  regimen: Regimen,
  events: AdministrationEvent[],
): string[] =>
  occurrence.item_ids.filter((id) => {
    const item = regimen.items.find((entry) => entry.id === id)!
    return !events.some((event) => {
      if (event.regimen_item_id !== id || event.deleted_at || event.status === 'entered_in_error') {
        return false
      }
      if (event.scheduled_at) {
        return (
          pharmacology.localDateForInstant(new Date(event.scheduled_at), occurrence.timezone) ===
          occurrence.date
        )
      }
      return (
        completionDate(
          event,
          {
            ...item,
            scheduled_local_time: item.scheduled_local_time ?? regimen.reminder.scheduled_local_time,
          },
          occurrence.timezone,
        ) === occurrence.date
      )
    })
  })

export const deliverRegimenReminders = async (user: string, now = new Date()): Promise<number> => {
  const timezone = await getUserTimezone(user)
  return withUserTransaction(user, async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock(184754)')
    await tx.query('SELECT id FROM regimens ORDER BY id FOR SHARE')
    const regimens = await pharmacology.listRegimens(tx, 'active')
    const occurrences = regimenReminderOccurrences(regimens, timezone, now)
    const ids = [...new Set(occurrences.flatMap((entry) => entry.item_ids))]
    const events = ids.length
      ? (
          await tx.query<AdministrationEvent>(
            `SELECT regimen_item_id,administered_at,scheduled_at,status,deleted_at FROM administration_events
       WHERE regimen_item_id=ANY($1::uuid[]) AND deleted_at IS NULL AND status<>'entered_in_error'
       AND administered_at >= $2 AND administered_at <= $3`,
            [ids, new Date(now.getTime() - 9 * 86_400_000), new Date(now.getTime() + 9 * 86_400_000)],
          )
        ).rows.map((row) => ({
          ...row,
          administered_at: new Date(row.administered_at).toISOString(),
          scheduled_at: row.scheduled_at ? new Date(row.scheduled_at).toISOString() : null,
        }))
      : []
    const notify = createNotifier({
      getPreference: (_user, type) => notifications.getNotificationPreference(tx, type),
      insert: (_user, input) => notifications.insertNotification(tx, input),
      prune: (_user, read, any) => notifications.pruneNotifications(tx, read, any),
      revise: (_user, target, patch) => notifications.reviseNotification(tx, target, patch),
      reviseOpen: (_user, keys, patch) => notifications.reviseOpenNotifications(tx, keys, patch),
    })
    let delivered = 0
    const activeKeys: string[] = []
    for (const occurrence of occurrences) {
      const regimen = regimens.find((entry) => entry.id === occurrence.regimen_id)!
      const pending = unrecordedRegimenItems(occurrence, regimen, events)
      if (!pending.length) continue
      activeKeys.push(occurrence.key)
      if (now.getTime() - occurrence.due_at > GRACE) continue
      const result = await notify.raise(user, {
        type: 'regimen_reminder',
        title: 'Regimen reminder',
        body:
          occurrence.offset < 0
            ? 'A scheduled regimen is coming up. Open Treatments to review.'
            : 'A scheduled regimen has no recorded outcome yet. Open Treatments to review.',
        link: `/treatments?view=today&action=confirm&regimen=${regimen.id}&date=${occurrence.date}`,
        data: {
          regimen_id: regimen.id,
          item_ids: pending,
          scheduled_at: occurrence.scheduled_at,
          timezone: occurrence.timezone,
          date: occurrence.date,
          offset_minutes: occurrence.offset,
        },
        dedupe_key: occurrence.key,
      })
      if (result) delivered++
    }
    await tx.query(
      `UPDATE notifications SET read_at=$1,push=false WHERE type='regimen_reminder'
      AND read_at IS NULL AND NOT (dedupe_key=ANY($2::text[]))`,
      [now, activeKeys],
    )
    return delivered
  })
}
