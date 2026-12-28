import { parentPort } from 'node:worker_threads'

import type { FileJob, FileResult } from './activity-file-reader.ts'

import { parseActivityFit } from '../integrations/garmin/fit.ts'
import { parseFitBuffer } from './fit-parser.ts'
import { readArchive } from './read-archive.ts'
import { parseZeroFirestore } from './zero-export.ts'

const zeroBytes = (bytes: Uint8Array) => {
  if (bytes[0] !== 80 || bytes[1] !== 75) return bytes
  const entries = readArchive(bytes, /(^|\/)firestore\.json$/i, 16 * 1024 * 1024)
  if (entries.size !== 1) throw new Error('Expected one export')
  const entry = entries.values().next().value
  if (!entry) throw new Error('Missing export')
  return entry
}
const parse = async ({ kind, bytes }: FileJob): Promise<FileResult> => {
  try {
    if (kind === 'garmin') return { value: parseActivityFit(bytes) }
    if (kind === 'fit') return { value: await parseFitBuffer(Buffer.from(bytes)) }
    const value = parseZeroFirestore(new TextDecoder('utf-8', { fatal: true }).decode(zeroBytes(bytes)))
    if (value.fasts.length > 10000) return { invalid: true }
    return { value }
  } catch {
    return { invalid: true }
  }
}
parentPort?.on('message', async (job: FileJob) => parentPort?.postMessage(await parse(job)))
parentPort?.postMessage('ready')
