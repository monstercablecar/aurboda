import { parseActivityWatchExport, type ActivityWatchSyncResponse } from '@aurboda/api-spec'
import axios from 'axios'
import { useEffect, useRef, useState } from 'preact/hooks'

import { API_URL } from '../config'
import { auth } from '../state/auth'

type Preview = ReturnType<typeof parseActivityWatchExport>
export function ManualActivityWatchImport() {
  return <ManualActivityWatchImportSession key={auth.value.token ?? 'signed-out'} />
}
function ManualActivityWatchImportSession() {
  const token = auth.value.token
  const [preview, setPreview] = useState<Preview | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const selection = useRef(0)
  useEffect(() => {
    selection.current++
    setPreview(null)
    setMessage('')
    setBusy(false)
    return () => {
      selection.current++
      abort.current?.abort()
    }
  }, [token])
  const choose = async (file?: File) => {
    const version = ++selection.current
    setPreview(null)
    setMessage('')
    if (!file) return
    if (file.size > 25 * 1024 * 1024) {
      setMessage('Choose a JSON export up to 25 MiB. Export individual buckets for larger histories.')
      return
    }
    try {
      const parsed = parseActivityWatchExport(JSON.parse(await file.text()))
      if (version === selection.current && token === auth.value.token) setPreview(parsed)
    } catch {
      if (version === selection.current) {
        setMessage(
          'Could not read app-usage events. Choose an ActivityWatch JSON bucket export with device hostnames; CSV and settings exports are not supported.',
        )
      }
    }
  }
  const upload = async () => {
    if (!preview || !token) return
    const controller = new AbortController()
    abort.current = controller
    const stillCurrent = () => token === auth.value.token && !controller.signal.aborted
    setBusy(true)
    let confirmed = 0
    try {
      for (const batch of preview.batches) {
        if (!stillCurrent()) return
        const response = await axios.post<ActivityWatchSyncResponse>(
          `${API_URL}/sync/activitywatch/import`,
          batch,
          {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          },
        )
        if (!stillCurrent()) return
        if (
          !response.data.success ||
          response.data.result?.status !== 'success' ||
          response.data.result.records_stored !== batch.events.length
        ) {
          throw new Error('Incomplete acknowledgement')
        }
        confirmed += batch.events.length
        setMessage(
          `${confirmed.toLocaleString()} of ${preview.eventCount.toLocaleString()} events processed. Existing observations are kept unchanged.`,
        )
      }
      setMessage(
        `Import complete: ${confirmed.toLocaleString()} events processed. Repeated source events were skipped; native usage was not replaced.`,
      )
      setPreview(null)
    } catch {
      if (stillCurrent()) {
        setMessage(
          `Import interrupted after ${confirmed.toLocaleString()} confirmed events. Retry this file safely; already imported events will be skipped.`,
        )
      }
    } finally {
      if (stillCurrent()) setBusy(false)
    }
  }
  return (
    <section id="manual-import" class="settings-section">
      <h2>Manual ActivityWatch data</h2>
      <p>
        In ActivityWatch, export your app-usage buckets as JSON. Choose that file here to add historical
        events. Existing observations are kept unchanged, and importing the same events again does not create
        duplicates.
      </p>
      <input
        aria-label="ActivityWatch JSON export"
        type="file"
        accept=".json,application/json"
        disabled={busy}
        onChange={(event) => void choose(event.currentTarget.files?.[0])}
      />
      {preview && (
        <p>
          {preview.eventCount.toLocaleString()} app-usage events ready. {preview.skippedBuckets} unsupported
          buckets skipped.
        </p>
      )}
      <button disabled={!preview || busy || !token} onClick={() => void upload()}>
        {busy ? 'Importing…' : 'Add ActivityWatch data'}
      </button>
      {message && <p role="status">{message}</p>}
    </section>
  )
}
