import { zipSync, strToU8 } from 'fflate'
import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'

import { readActivityFile, withinFileLimit } from './activity-file-reader.ts'
const file = strToU8(
  JSON.stringify([
    {
      id: 'abc',
      isEnded: true,
      goal: { hours: 16 },
      start: '2024-02-01T08:00:00Z',
      end: '2024-02-02T01:00:00Z',
    },
  ]),
)
test('parses the exact FIT slice off thread', async () => {
  const bytes = await readFile(new URL('./__fixtures__/sample.fit', import.meta.url))
  const larger = Buffer.concat([Buffer.alloc(50), bytes])
  const [fit] = await readActivityFile('fit', larger.subarray(50))
  expect(fit?.activity_type).toBe('running_treadmill')
  expect(fit?.start_time).toBeInstanceOf(Date)
})
test('reads raw Zero and a nested export but refuses ambiguous archives', async () => {
  const parsed = await readActivityFile('zero', file)
  expect(parsed.fasts).toHaveLength(1)
  expect(
    await readActivityFile('zero', zipSync({ 'export/firestore.json': file, 'ignored.txt': file })),
  ).toEqual(parsed)
  await expect(
    readActivityFile('zero', zipSync({ 'firestore.json': file, 'two/firestore.json': file })),
  ).rejects.toThrow()
  await expect(readActivityFile('zero', zipSync({ 'wrong.json': file }))).rejects.toThrow()
})
test('bounds inflated data and accepts later jobs', async () => {
  await expect(
    readActivityFile('zero', zipSync({ 'firestore.json': new Uint8Array(17 * 1024 * 1024) })),
  ).rejects.toThrow()
  expect((await readActivityFile('zero', file)).fasts).toHaveLength(1)
})

test('accepts the Garmin download ceiling only for Garmin', () => {
  const max = 50 * 1024 * 1024
  expect(withinFileLimit('garmin', max)).toBe(true)
  expect(withinFileLimit('garmin', max + 1)).toBe(false)
  expect(withinFileLimit('fit', max)).toBe(false)
})
