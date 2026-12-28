import { test, vi, expect } from 'vitest'

import { previewPage, estimateRecipe } from './page-preview.ts'
import { parseSchemaOrgRecipe } from './recipes/schema-org.ts'
import { safeFetchGet } from './safe-fetch.ts'
vi.mock('./safe-fetch.ts', () => ({ safeFetchGet: vi.fn() }))
const service = { getByName: vi.fn() }
test('refuses non-HTTPS, credentials and custom ports before making a request', async () => {
  for (const url of ['http://example.org', 'https://user@example.org', 'https://example.org:8888', 'wrong']) {
    expect(await previewPage('a', url, 'link', service)).toBeNull()
  }
  expect(safeFetchGet).not.toHaveBeenCalled()
})
test('reads plain text only and drops page tracking images', async () => {
  vi.mocked(safeFetchGet).mockResolvedValueOnce({
    status: 200,
    headers: { 'content-type': 'text/html' },
    data: Buffer.from(
      '<head><title>Page</title><meta property="og:image" content="https://example.org/x"></head>',
    ),
  } as Awaited<ReturnType<typeof safeFetchGet>>)
  expect(await previewPage('a', 'https://example.org', 'link', service)).toEqual({
    host: 'example.org',
    title: 'Page',
    description: null,
  })
})
test('estimates complete per-serving values only, converting units and declining partial matches', async () => {
  const recipe = parseSchemaOrgRecipe(
    '<script type="application/ld+json">' +
      JSON.stringify({
        '@type': 'Recipe',
        name: 'Bread',
        recipeYield: '4 servings',
        recipeIngredient: ['1 kg flour', '100 g sugar'],
      }) +
      '</script>',
    'https://example.org',
  )
  if (!recipe) throw new Error('No recipe')
  const food = { default_quantity: 100, default_unit: 'g', calories: 300 }
  expect(await estimateRecipe(recipe, async (name) => (name === 'flour' ? food : null))).toBeUndefined()
  expect(await estimateRecipe(recipe, async () => food)).toEqual({ calories: 825 })
})
test('never estimates from a partial list or a truncated ingredient', async () => {
  for (const extra of [{ name: 'salt' }, 'a'.repeat(501)]) {
    const recipe = parseSchemaOrgRecipe(
      '<script type="application/ld+json">' +
        JSON.stringify({
          '@type': 'Recipe',
          name: 'Bread',
          recipeYield: '4 servings',
          recipeIngredient: ['1 kg flour', extra],
        }) +
        '</script>',
      'https://example.org',
    )
    if (!recipe) throw new Error('No recipe')
    const lookup = vi.fn()
    expect(await estimateRecipe(recipe, lookup)).toBeUndefined()
    expect(lookup).not.toHaveBeenCalled()
  }
})
