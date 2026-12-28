import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'preact/hooks'

import { uploadZeroExport } from '../../state/api'
import { auth } from '../../state/auth'

export function ZeroUpload() {
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const upload = async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    input.value = ''
    if (!file || busy) return
    if (file.size > 10 * 1024 * 1024) {
      setMessage('Choose a file under 10 MB.')
      return
    }
    const session = auth.value.token
    setBusy(true)
    setMessage('')
    try {
      const result = await uploadZeroExport(file)
      if (auth.value.token !== session) return
      setMessage(
        `Imported ${result.imported} fasts. Skipped ${result.duplicates} duplicates, ${result.ongoing} ongoing and ${result.unreadable} unreadable.`,
      )
      if (result.imported) void client.invalidateQueries()
    } catch {
      if (auth.value.token === session) {
        setMessage(
          'Could not import this export. Check the file and try again after any other import finishes.',
        )
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <div class="fit-upload">
      <label class="fit-upload-area">
        <input
          type="file"
          class="fit-upload-input"
          accept=".json,.zip"
          disabled={busy}
          onChange={(event) => void upload(event.currentTarget)}
        />
        <span class="fit-upload-label">{busy ? 'Importing…' : 'Import Zero fasts'}</span>
        <span class="fit-upload-hint">Choose the Zero ZIP export or firestore.json (up to 10 MB).</span>
      </label>
      <div role="status">{message}</div>
    </div>
  )
}
