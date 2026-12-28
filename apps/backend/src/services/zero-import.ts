import type { ActivityNotifier } from './deduction-queue.ts'
import type { ZeroFirestore } from './zero-export.ts'

import { adoptCatalogActivityType } from '../db/activity-type-definitions.ts'
import { withUserTransaction } from '../db/connection.ts'
export async function importZero(user: string, parsed: ZeroFirestore, notify?: ActivityNotifier) {
  const { fasts, ongoing, unreadable } = parsed
  if (!fasts.length) return { imported: 0, duplicates: 0, ongoing, unreadable }
  const type = await adoptCatalogActivityType(user, 'fasting')
  if (!type) throw new Error('Fasting activity type unavailable')
  const added = await withUserTransaction(user, async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext(current_database()),hashtext('zero-import'))")
    const inserted = []
    for (const fast of fasts) {
      const { id, start, end, goal_hours } = fast
      const data = {
        kind: end.getTime() - start.getTime() > 86400000 ? 'extended' : 'intermittent',
        goal_hours,
      }
      const result = await tx.query(
        `INSERT INTO activities(source,external_id,activity_type,start_time,end_time,title,data)
    SELECT 'zero',$1::varchar,$2::varchar,$3::timestamptz,$4::timestamptz,'Fasting',$5::jsonb
    WHERE NOT EXISTS (SELECT 1 FROM activities WHERE deleted_at IS NULL AND activity_type=$2::varchar AND
      start_time BETWEEN $3::timestamptz - interval '1 minute' AND $3::timestamptz + interval '1 minute' AND
      end_time BETWEEN $4::timestamptz - interval '1 minute' AND $4::timestamptz + interval '1 minute')
    ON CONFLICT DO NOTHING RETURNING id`,
        ['zero-fast-' + id, type.name, start, end, JSON.stringify(data)],
      )
      if (result.rows.length) inserted.push(fast)
    }
    return inserted
  })
  if (added.length) {
    notify?.(
      user,
      type.name,
      new Date(Math.min(...added.map((f) => f.start.getTime()))),
      new Date(Math.max(...added.map((f) => f.end.getTime()))),
    )
  }
  return { imported: added.length, duplicates: fasts.length - added.length, ongoing, unreadable }
}
