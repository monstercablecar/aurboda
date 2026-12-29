import { test, expect } from 'vitest'

import { deviceQueue } from './device-queue.ts'
test('serializes multiple workout events behind a manual sync and coalesces retries', async () => {
  const queue = deviceQueue()
  const manual = Promise.withResolvers<void>()
  const first = Promise.withResolvers<void>()
  const end = Promise.withResolvers<void>()
  const seen: number[] = []
  const running = queue.exclusive('alice', () => manual.promise)
  queue.enqueue('alice', '1', async () => {
    seen.push(1)
    await first.promise
  })
  queue.enqueue('alice', '2', async () => {
    seen.push(2)
    end.resolve()
  })
  queue.enqueue('alice', '2', async () => {
    seen.push(3)
  })
  expect(seen).toEqual([])
  manual.resolve()
  await running
  expect(seen).toEqual([1])
  first.resolve()
  await end.promise
  expect(seen).toEqual([1, 2])
})
