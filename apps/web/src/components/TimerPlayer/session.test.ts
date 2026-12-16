// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'

import { startActivity } from '../../state/api'
import { resetQuerySession } from '../../state/queryClient'
import { timerRunner } from './runner'
vi.mock('../../state/api', () => ({
  startActivity: vi.fn(),
  stopActivity: vi.fn(),
  softDeleteActivity: vi.fn(),
}))
vi.mock('./timerAudio', () => ({ createTimerAudio: () => ({ unlock: vi.fn(), schedule: () => vi.fn() }) }))
vi.mock('../../utils/keepAwake', () => ({ keepScreenAwake: () => vi.fn() }))
afterEach(() => {
  timerRunner.cancel()
  vi.useRealTimers()
  vi.clearAllMocks()
})
test.each([1000, 11000])('session replacement at %i ms cancels pending timers and retries', async (ms) => {
  vi.useFakeTimers()
  vi.mocked(startActivity).mockRejectedValue(new Error('offline'))
  timerRunner.start({
    activity_type: 'meditation',
    fields: { notes: 'only account A' },
    timer: {
      id: '0b9f3c1e-2a4d-4e5f-8a6b-7c8d9e0f1a2b',
      bells: [],
      count_in_s: 10,
      count_in_ticks: false,
      at_length: 'stop',
      length_s: 60,
      start_sound: null,
      end_sound: null,
      vibrate: false,
    },
  })
  await vi.advanceTimersByTimeAsync(ms)
  resetQuerySession()
  expect(timerRunner.run.value).toBeNull()
  await vi.advanceTimersByTimeAsync(120000)
  expect(startActivity).toHaveBeenCalledTimes(ms < 10000 ? 0 : 1)
})
