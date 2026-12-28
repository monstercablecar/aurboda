import { Unzip, UnzipInflate } from 'fflate'

/** Bound actual output across every selected entry, even with inaccurate ZIP metadata. */
export function readArchive(bytes: Uint8Array, match: RegExp, limit: number) {
  const entries = new Map<string, Uint8Array>()
  let total = 0,
    count = 0,
    pending = 0
  const reader = new Unzip((file) => {
    if (++count > 1000) throw new Error('Too many files')
    if (!match.test(file.name)) return
    if (entries.has(file.name) || (file.originalSize ?? 0) > limit - total) {
      throw new Error('Invalid archive entry')
    }
    pending++
    const chunks: Uint8Array[] = []
    file.ondata = (err, chunk, final) => {
      if (err) throw err
      total += chunk.length
      if (total > limit) throw new Error('Archive too large')
      chunks.push(chunk)
      if (final) {
        entries.set(file.name, Buffer.concat(chunks))
        pending--
      }
    }
    file.start()
  })
  reader.register(UnzipInflate)
  for (let i = 0; i < bytes.length; i += 4096) {
    reader.push(bytes.subarray(i, i + 4096), i + 4096 >= bytes.length)
  }
  if (pending) throw new Error('Incomplete archive')
  return entries
}
