import type { NutrientFields } from '@aurboda/api-spec'

import { NUTRIENT_FIELDS } from '@aurboda/api-spec'
import { useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useLocation } from 'preact-iso'
import { useState } from 'preact/hooks'

import { API_URL } from '../config'
import { addFoodItemApi } from '../state/api'
import { auth } from '../state/auth'
import { feedLink } from './feed-link'
import './PagePreview.css'

interface Preview {
  title: string
  host: string
  description?: string
  ingredients?: string[]
  servings?: number
  nutrients?: NutrientFields
  estimated?: boolean
}
export function FeedPreview({ content }: { content: string }) {
  if (!auth.value.token) return null
  const url = feedLink(content)
  return url ? <PagePreview key={url} url={url} kind="link" /> : null
}
const saveDisabled = (busy: boolean, name: string) => busy || !name.trim()
export function PagePreview({ url, kind }: { url: string; kind: 'recipe' | 'link' }) {
  const [preview, setPreview] = useState<Preview>()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [session] = useState(auth.value.token)
  const { route } = useLocation()
  const client = useQueryClient()
  if (!session || auth.value.token !== session) return null
  const read = async () => {
    setBusy(true)
    setError('')
    try {
      const response = await fetch(API_URL + '/food-items/page-preview', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + session, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, kind }),
      })
      if (!response.ok) throw new Error('Preview unavailable')
      const body = await response.json()
      if (auth.value.token === session) {
        setPreview(body.data)
        setName(body.data.title)
      }
    } catch {
      setError(
        kind === 'recipe'
          ? 'No readable recipe found. Try the direct recipe address.'
          : 'This page could not be previewed.',
      )
    } finally {
      setBusy(false)
    }
  }
  const save = async () => {
    if (!preview || auth.value.token !== session || busy) return
    setBusy(true)
    setError('')
    try {
      const item = await addFoodItemApi({
        ...preview.nutrients,
        name: name.trim(),
        default_quantity: 1,
        default_unit: 'serving',
        source: 'recipe',
      })
      if (session !== auth.value.token) return
      void client.invalidateQueries({ queryKey: ['foodItems'] })
      route('/food-items/' + item.id)
    } catch (cause) {
      setError(
        isAxiosError(cause) && cause.response?.status === 409
          ? 'You already have a food with this name. Choose a different name.'
          : 'Could not save this food item.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <div class="page-preview">
      {!preview ? (
        <button type="button" class="btn-link" disabled={busy} onClick={read}>
          {busy
            ? 'Reading…'
            : kind === 'recipe'
              ? 'Preview recipe'
              : 'Preview link from ' + new URL(url).hostname}
        </button>
      ) : (
        <section>
          <small>{preview.host}</small>
          <h3>
            <a href={url} target="_blank" rel="noreferrer noopener">
              {preview.title}
            </a>
          </h3>
          {preview.description && <p>{preview.description}</p>}
          {kind === 'recipe' && (
            <>
              {preview.servings && <p>Serves {preview.servings}</p>}
              {preview.ingredients?.length ? (
                <details>
                  <summary>Ingredients ({preview.ingredients.length})</summary>
                  <ul>
                    {preview.ingredients.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
              <p>
                {preview.nutrients
                  ? preview.estimated
                    ? 'Estimated per serving from matching foods'
                    : 'Per serving from the recipe'
                  : 'No reliable nutrition per serving. You can add it after saving.'}
              </p>
              {preview.nutrients && (
                <ul>
                  {Object.entries(preview.nutrients).map(([field, value]) => (
                    <li key={field}>
                      {NUTRIENT_FIELDS.find((f) => f.name === field)?.label} · {value}{' '}
                      {NUTRIENT_FIELDS.find((f) => f.name === field)?.unit}
                    </li>
                  ))}
                </ul>
              )}
              <label>
                Food name{' '}
                <input value={name} maxLength={255} onInput={(e) => setName(e.currentTarget.value)} />
              </label>
              <button type="button" class="btn-primary" disabled={saveDisabled(busy, name)} onClick={save}>
                Save as food item
              </button>
            </>
          )}
        </section>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
