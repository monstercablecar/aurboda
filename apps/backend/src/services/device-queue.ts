/** Keep distinct notifications queued while manual imports or account changes own their source. */
export function deviceQueue() {
  const running = new Set<string>()
  const waiting = new Map<string, { owner: string; run: () => void }>()
  const drain = () => {
    for (const [key, job] of waiting) {
      if (running.size >= 8) break
      if (running.has(job.owner)) continue
      waiting.delete(key)
      job.run()
    }
  }
  async function exclusive<T>(owner: string, action: () => Promise<T>) {
    if (running.has(owner) || running.size >= 8) return null
    running.add(owner)
    try {
      return await action()
    } finally {
      running.delete(owner)
      queueMicrotask(drain)
    }
  }
  function enqueue(owner: string, event: string, action: () => Promise<unknown>) {
    const key = JSON.stringify([owner, event])
    if (waiting.has(key)) return true
    if (waiting.size >= 200) return false
    waiting.set(key, {
      owner,
      run: () => {
        void exclusive(owner, action).catch(() => undefined)
      },
    })
    drain()
    return true
  }
  return { exclusive, enqueue }
}
