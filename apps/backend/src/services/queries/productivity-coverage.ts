import type { ProductivityCoverage } from '@aurboda/api-spec'

import { query } from '../../db/connection.ts'

export const getProductivityCoverage = async (user: string): Promise<ProductivityCoverage> => {
  const result = await query(
    user,
    `SELECT MIN(start_time) AS earliest, MAX(end_time) AS latest
     FROM productivity WHERE deleted_at IS NULL`,
  )
  return {
    earliest: result.rows[0].earliest?.toISOString() ?? null,
    latest: result.rows[0].latest?.toISOString() ?? null,
  }
}
