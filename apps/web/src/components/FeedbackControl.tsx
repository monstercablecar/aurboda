import type { CreateFeedbackBody } from '@aurboda/api-spec'

import { useEffect, useRef, useState } from 'preact/hooks'

import { feedbackError, feedbackLabels, sendFeedback } from '../state/api/feedback'
import { auth } from '../state/auth'
import { currentSessionGeneration } from '../state/sessionBoundary'
import { newId } from '../utils/uuid'
import './FeedbackControl.css'

export function FeedbackControl() {
  const dialog = useRef<HTMLDialogElement>(null)
  const launcher = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [category, setCategory] = useState<CreateFeedbackBody['category']>('bug')
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const id = useRef(newId())
  const fileInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (open) dialog.current?.showModal()
    else if (dialog.current?.open) dialog.current.close()
  }, [open])
  const close = () => {
    setOpen(false)
    launcher.current?.focus()
  }
  const reset = () => {
    id.current = newId()
    setTitle('')
    setMessage('')
    setFiles([])
    setSent(false)
    setError('')
    if (fileInput.current) fileInput.current.value = ''
  }
  const submit = async (event: Event) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    const generation = currentSessionGeneration()
    try {
      await sendFeedback({ id: id.current, category, title, message }, files)
      if (generation === currentSessionGeneration()) {
        setSent(true)
        setFiles([])
        setTitle('')
        setMessage('')
      }
    } catch (reason) {
      if (generation === currentSessionGeneration()) {
        setError(feedbackError(reason, 'Feedback could not be sent. Please retry.'))
      }
    } finally {
      if (generation === currentSessionGeneration()) setBusy(false)
    }
  }
  if (!auth.value.token) return null
  return (
    <>
      <button
        ref={launcher}
        type="button"
        class="feedback-launcher"
        onClick={() => {
          if (sent) reset()
          setOpen(true)
        }}
        aria-haspopup="dialog"
      >
        Feedback
      </button>
      <dialog
        ref={dialog}
        class="feedback-dialog"
        aria-labelledby="feedback-heading"
        onCancel={(e) => {
          e.preventDefault()
          close()
        }}
        onClose={() => {
          setOpen(false)
          launcher.current?.focus()
        }}
      >
        <div class="feedback-heading">
          <h2 id="feedback-heading">Send feedback</h2>
          <button type="button" onClick={close} aria-label="Close feedback">
            ✕
          </button>
        </div>
        {sent ? (
          <div role="status">
            <p>Thanks! Your feedback has been sent to the administrators.</p>
            <button type="button" onClick={close}>
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={submit}>
            <p>Report a bug, suggest a feature, or tell us how Aurboda is working for you.</p>
            <label>
              Type
              <select
                value={category}
                onChange={(e) => setCategory(e.currentTarget.value as CreateFeedbackBody['category'])}
                disabled={busy}
              >
                {Object.entries(feedbackLabels).map(([value, label]) => (
                  <option value={value} key={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Subject
              <input
                required
                maxLength={160}
                value={title}
                onInput={(e) => setTitle(e.currentTarget.value)}
                disabled={busy}
              />
            </label>
            <label>
              Details
              <textarea
                required
                maxLength={10000}
                rows={5}
                value={message}
                onInput={(e) => setMessage(e.currentTarget.value)}
                disabled={busy}
                placeholder="What happened, or what would you like to see? For a bug, include steps to reproduce it."
              />
            </label>
            <label>
              Screenshots (optional)
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                disabled={busy}
                onChange={(e) => {
                  const selected = Array.from(e.currentTarget.files ?? [])
                  if (
                    selected.length > 3 ||
                    selected.some(
                      (file) =>
                        file.size > 3 * 1024 * 1024 ||
                        !['image/png', 'image/jpeg', 'image/webp'].includes(file.type),
                    )
                  ) {
                    setError('Choose up to three PNG, JPEG or WebP screenshots, 3 MB each.')
                    e.currentTarget.value = ''
                    setFiles([])
                    return
                  }
                  setFiles(selected)
                  setError('')
                }}
              />
            </label>
            <p class="feedback-hint">
              Up to 3 images, 3 MB each. Your account name, message and screenshots are visible to
              administrators. Check screenshots for anything you do not want to share.
            </p>
            {files.length > 0 && (
              <ul>
                {files.map((file, index) => (
                  <li key={index}>
                    {file.name}{' '}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setFiles(files.filter((_, i) => i !== index))
                        if (fileInput.current) fileInput.current.value = ''
                      }}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {error && <p role="alert">{error}</p>}
            <div class="feedback-actions">
              <button type="button" onClick={reset} disabled={busy}>
                Start over
              </button>
              <button type="button" onClick={close}>
                Close
              </button>
              <button type="submit" disabled={busy || !title.trim() || !message.trim()}>
                {busy ? 'Sending…' : 'Send feedback'}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </>
  )
}
