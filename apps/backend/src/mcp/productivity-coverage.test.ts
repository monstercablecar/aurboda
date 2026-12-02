import { expect, it, vi } from 'vitest'

import type * as QueryModule from '../services/queries/index.ts'

import { registerQueryTools } from './query-tools.ts'

const coverage = vi.hoisted(() => vi.fn())
vi.mock('../services/queries/index.ts', async (original) => ({
  ...(await original<typeof QueryModule>()),
  getProductivityCoverage: coverage,
}))

it.each([
  { earliest: null, latest: null },
  { earliest: '2009-03-14T18:00:00.000Z', latest: '2026-12-01T12:00:00.000Z' },
])('registers account-scoped usage coverage with REST-equivalent results: %j', async (bounds) => {
  coverage.mockResolvedValue(bounds)
  const tool = vi.fn()
  registerQueryTools({ tool } as unknown as Parameters<typeof registerQueryTools>[0], 'synthetic-user')
  const registered = tool.mock.calls.find(([name]) => name === 'get_productivity_coverage')
  expect(registered).toBeDefined()
  const response = await registered![3]({ tz: 'UTC' })
  const json = JSON.parse(response.content[0].text)
  expect(json.success).toBe(true)
  expect(coverage).toHaveBeenLastCalledWith('synthetic-user')
  for (const key of ['earliest', 'latest'] as const) {
    if (bounds[key] === null) expect(json.data[key]).toBeNull()
    else expect(new Date(json.data[key]).toISOString()).toBe(bounds[key])
  }
})
