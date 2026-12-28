import { Worker } from 'node:worker_threads'

import type { FitActivity as GarminFit } from '../integrations/garmin/fit.ts'
import type { FitActivity } from './fit-parser.ts'
import type { ZeroFirestore } from './zero-export.ts'

import { MAX_FILE_BYTES } from '../integrations/garmin/file-limit.ts'
import { createWorkerPool } from './worker-pool.ts'
export interface ParsedFiles {
  fit: FitActivity[]
  zero: ZeroFirestore
  garmin: GarminFit | null
}
export interface FileJob {
  kind: keyof ParsedFiles
  bytes: Uint8Array
}
export type FileResult = { value: ParsedFiles[keyof ParsedFiles] } | { invalid: true }
const run = createWorkerPool<FileJob, FileResult>({
  name: 'activity import',
  idleMs: 10000,
  maxWorkers: 2,
  startWorker: () =>
    new Worker(new URL('./activity-file-worker.ts', import.meta.url), {
      resourceLimits: { maxOldGenerationSizeMb: 256 },
    }),
})
export const withinFileLimit = (kind: keyof ParsedFiles, size: number) =>
  size <= (kind === 'garmin' ? MAX_FILE_BYTES : 32 * 1024 * 1024)
export async function readActivityFile<K extends keyof ParsedFiles>(
  kind: K,
  bytes: Uint8Array,
  limitMs = 15000,
): Promise<ParsedFiles[K]> {
  if (!withinFileLimit(kind, bytes.byteLength)) throw new Error('Activity file too large')
  const result = await run({ kind, bytes: Uint8Array.from(bytes) }, limitMs)
  if (result === 'timeout') throw new Error('Activity file exceeded processing limits')
  if ('invalid' in result) throw new Error('Unreadable activity file')
  return result.value as ParsedFiles[K]
}
export const readGarminFit = (bytes: Uint8Array) => readActivityFile('garmin', bytes)
