import { useEffect, useState } from 'preact/hooks'

import { API_URL } from '../config'
import { auth } from '../state/auth'
import { SettingsSection } from './SettingsSection'

export function AndroidUpdate() {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [availableFor, setAvailableFor] = useState<string>()
  const token = auth.value.is_admin ? auth.value.token : undefined
  useEffect(() => {
    setAvailableFor(undefined)
    if (!token || !API_URL) return
    const controller = new AbortController()
    void fetch(API_URL + '/admin/android-updates/version.json', {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) return
        const manifest = await response.json()
        if (
          !controller.signal.aborted &&
          Number.isSafeInteger(manifest.versionCode) &&
          manifest.versionCode > 0
        ) {
          setAvailableFor(token)
        }
      })
      .catch(() => setAvailableFor((current) => (current === token ? undefined : current)))
    return () => controller.abort()
  }, [token])
  if (!token || availableFor !== token) return null
  const download = async () => {
    if (!token || busy) return
    setBusy(true)
    setFailed(false)
    try {
      const response = await fetch(API_URL + '/admin/android-updates/aurboda.apk', {
        cache: 'no-store',
        redirect: 'error',
        headers: { Authorization: 'Bearer ' + token },
      })
      if (
        !response.ok ||
        !response.headers.get('content-type')?.includes('application/vnd.android.package-archive')
      ) {
        throw new Error('Update unavailable')
      }
      const apk = await response.blob()
      if (auth.value.token !== token || !auth.value.is_admin) return
      const url = URL.createObjectURL(apk)
      const link = document.createElement('a')
      link.download = 'aurboda.apk'
      link.href = url
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <SettingsSection title="Android updates">
      <p>
        Open these settings in your phone’s browser to download the signed app. After installation, sign in to
        receive future update prompts.
      </p>
      <button type="button" class="btn-secondary" disabled={busy} onClick={download}>
        {busy ? 'Downloading…' : 'Download Android app'}
      </button>
      {failed && <p role="alert">Could not download the update. Check your connection and sign in again.</p>}
    </SettingsSection>
  )
}
