import type { FeedbackAttachment, FeedbackListQuery, FeedbackSubmission } from '@aurboda/api-spec'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'preact/hooks'

import {
  exportFeedback,
  feedbackError,
  feedbackImage,
  feedbackAccessDenied,
  feedbackLabels,
  feedbackStatuses,
  listFeedback,
  updateFeedback,
} from '../../state/api/feedback'
import { auth } from '../../state/auth'
import { currentSessionGeneration } from '../../state/sessionBoundary'
import './style.css'

function Screenshot({ image }: { image: FeedbackAttachment }) {
  const [requested, setRequested] = useState(0)
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    if (!requested) return
    setError('')
    const controller = new AbortController()
    let objectUrl = ''
    void feedbackImage(image.id, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted || !auth.value.is_admin) return
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Screenshot could not be loaded.')
      })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [requested, image.id])
  return (
    <div class="feedback-screenshot">
      {url ? (
        <a href={url} download={image.filename}>
          <img src={url} alt={`Attached ${image.filename}`} />
          <span>Download screenshot</span>
        </a>
      ) : (
        <button
          type="button"
          onClick={() => setRequested((attempt) => attempt + 1)}
          disabled={requested > 0 && !error}
        >
          {requested && !error ? 'Loading…' : `View ${image.filename}`}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
function Submission({ item }: { item: FeedbackSubmission }) {
  const client = useQueryClient()
  const mutation = useMutation({
    mutationFn: (status: FeedbackSubmission['status']) => updateFeedback(item.id, { status }),
    onSettled: () => client.invalidateQueries({ queryKey: ['feedback'] }),
  })
  return (
    <article class="feedback-card">
      <div class="feedback-card-heading">
        <span class="feedback-kind">{feedbackLabels[item.category]}</span>
        <span>{feedbackStatuses[item.status]}</span>
      </div>
      <h2>{item.title}</h2>
      <p class="feedback-meta">
        {item.submitted_by} · {new Date(item.created_at).toLocaleString()}
      </p>
      <p class="feedback-message">{item.message}</p>
      {item.attachments.length > 0 && (
        <div class="feedback-screenshots">
          {item.attachments.map((image) => (
            <Screenshot key={image.id} image={image} />
          ))}
        </div>
      )}
      <label>
        Review status{' '}
        <select
          value={item.status}
          disabled={mutation.isPending}
          onChange={(e) => mutation.mutate(e.currentTarget.value as FeedbackSubmission['status'])}
        >
          {Object.entries(feedbackStatuses).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {mutation.isError && <p role="alert">Could not update the status. Please retry.</p>}
    </article>
  )
}
function FeedbackInbox() {
  const [category, setCategory] = useState<FeedbackListQuery['category']>()
  const [status, setStatus] = useState<FeedbackListQuery['status']>()
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined])
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const query = useQuery({
    queryKey: ['feedback', category, status, cursors.at(-1)],
    queryFn: ({ signal }) => listFeedback({ category, status, before: cursors.at(-1) }, signal),
    retry: false,
  })
  const download = async () => {
    if (exporting) return
    const generation = currentSessionGeneration()
    setExporting(true)
    setExportError('')
    try {
      const blob = await exportFeedback()
      if (generation !== currentSessionGeneration() || !auth.value.is_admin) return
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `aurboda-feedback-${new Date().toISOString().slice(0, 10)}.json`
      document.body.append(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      if (generation === currentSessionGeneration()) setExportError('Feedback export failed. Please retry.')
    } finally {
      if (generation === currentSessionGeneration()) setExporting(false)
    }
  }
  if (query.isError && feedbackAccessDenied(query.error)) {
    return (
      <div class="feedback-page">
        <h1>Feedback</h1>
        <p role="alert">Administrator access is required to review submissions.</p>
      </div>
    )
  }
  return (
    <div class="feedback-page">
      <a href="/admin">← Administration</a>
      <div class="feedback-page-heading">
        <div>
          <h1>Feedback</h1>
          <p>Review bug reports, feature requests and general feedback.</p>
        </div>
        <button type="button" onClick={() => void download()} disabled={exporting}>
          {exporting ? 'Exporting…' : 'Export all feedback (.json)'}
        </button>
      </div>
      <p class="feedback-hint">
        Feedback is stored separately from personal health data. The export includes every submission and
        screenshot, including those outside the current filters.
      </p>
      {exportError && <p role="alert">{exportError}</p>}
      <div class="feedback-filters">
        <label>
          Type
          <select
            value={category ?? ''}
            onChange={(e) => {
              setCategory((e.currentTarget.value || undefined) as FeedbackListQuery['category'])
              setCursors([undefined])
            }}
          >
            <option value="">All types</option>
            {Object.entries(feedbackLabels).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select
            value={status ?? ''}
            onChange={(e) => {
              setStatus((e.currentTarget.value || undefined) as FeedbackListQuery['status'])
              setCursors([undefined])
            }}
          >
            <option value="">All statuses</option>
            {Object.entries(feedbackStatuses).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {query.isPending && <p role="status">Loading feedback…</p>}
      {query.isError && (
        <p role="alert">
          {feedbackError(query.error, 'Could not load feedback.')}{' '}
          <button type="button" onClick={() => void query.refetch()}>
            Retry
          </button>
        </p>
      )}
      {query.data?.items.length === 0 && <p>No feedback matches these filters.</p>}
      {query.data?.items.map((item) => (
        <Submission key={item.id} item={item} />
      ))}
      <nav class="feedback-pagination" aria-label="Feedback pages">
        <button
          type="button"
          disabled={cursors.length < 2 || query.isFetching}
          onClick={() => setCursors(cursors.slice(0, -1))}
        >
          Previous
        </button>
        <span>Page {cursors.length}</span>
        <button
          type="button"
          disabled={!query.data?.next_cursor || query.isFetching}
          onClick={() => setCursors([...cursors, query.data?.next_cursor ?? undefined])}
        >
          Next
        </button>
      </nav>
    </div>
  )
}
export function Feedback() {
  if (!auth.value.token || !auth.value.is_admin) {
    return (
      <div class="feedback-page">
        <h1>Feedback</h1>
        <p>Administrator access is required to review submissions.</p>
      </div>
    )
  }
  return <FeedbackInbox />
}
