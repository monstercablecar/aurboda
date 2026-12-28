import type { Request, Response } from 'express'

import { EventEmitter } from 'node:events'
import { expect, test, vi } from 'vitest'

import { importSlot, processImport } from './import-slot.ts'
function reserve(user: string) {
  const req = { user } as Request<Record<string, never>>
  const res = Object.assign(new EventEmitter(), {
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  }) as unknown as Response
  const next = vi.fn()
  importSlot(req, res, next)
  return { req, res, next }
}
test('aborted uploads release reservations but active processing keeps its slot', async () => {
  const first = reserve('one')
  expect(first.next).toHaveBeenCalledOnce()
  first.res.emit('close')
  const { req, res, next } = reserve('one')
  const other = reserve('two')
  expect(other.next).toHaveBeenCalledOnce()
  other.res.emit('finish')
  const gate = Promise.withResolvers<void>()
  const running = processImport(async () => {
    await gate.promise
  })(req, res, next)
  res.emit('close')
  expect(reserve('one').res.status).toHaveBeenCalledWith(429)
  gate.resolve()
  await running
  const retry = reserve('one')
  expect(retry.next).toHaveBeenCalledOnce()
  retry.res.emit('finish')
})
