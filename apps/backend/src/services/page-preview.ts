import { ingredientAmountFor, NUTRIENT_FIELD_NAMES, type NutrientFields } from '@aurboda/api-spec'

import type { FoodItemsService } from './food-items.ts'

import { decodeHtml, parseHead } from './link-cards/parse-head.ts'
import { addsNothing } from './recipes/ingredient-rows.ts'
import { parseSchemaOrgRecipe } from './recipes/schema-org.ts'
import { safeFetchGet } from './safe-fetch.ts'

type Recipe = NonNullable<ReturnType<typeof parseSchemaOrgRecipe>>
export async function estimateRecipe(
  recipe: Recipe,
  lookup: (
    name: string,
  ) => Promise<(NutrientFields & { default_quantity?: number | null; default_unit?: string | null }) | null>,
) {
  const count = recipe.servings
  if (recipe.incomplete || !count || !recipe.ingredient_rows.length || recipe.ingredient_rows.length > 50) {
    return undefined
  }
  const rows = []
  for (const line of recipe.ingredient_rows) {
    if (addsNothing(line)) continue
    if (!line.name) return undefined
    const food = await lookup(line.name)
    if (!food?.default_quantity || food.default_quantity <= 0 || !food.default_unit) return undefined
    const amount = ingredientAmountFor(line, { default_unit: food.default_unit, portions: [] })
    if (!amount || !('quantity' in amount)) return undefined
    rows.push({ food, scale: amount.quantity / food.default_quantity / count })
  }
  if (!rows.length) return undefined
  return sumNutrients(rows)
}

function sumNutrients(rows: { food: NutrientFields; scale: number }[]) {
  const result: NutrientFields = {}
  for (const key of NUTRIENT_FIELD_NAMES) {
    if (!rows.every(({ food }) => typeof food[key] === 'number')) continue
    const total = rows.reduce((sum, { food, scale }) => sum + (food[key] ?? 0) * scale, 0)
    if (Number.isFinite(total) && total >= 0) result[key] = Math.round(total * 100) / 100
  }
  return Object.keys(result).length ? result : undefined
}

const active = new Set<string>()
export async function previewPage(
  user: string,
  raw: unknown,
  kind: unknown,
  service: Pick<FoodItemsService, 'getByName'>,
) {
  if (typeof raw !== 'string' || raw.length > 2000 || (kind !== 'link' && kind !== 'recipe')) return null
  const url = publicPageUrl(raw)
  if (!url || active.has(user) || active.size >= 8) return null
  active.add(user)
  try {
    const page = await fetchPage(url)
    if (!page) return null
    const { response, type } = page
    if (kind === 'link') {
      const card = parseHead(response.data, type, url.href)
      return card ? { title: card.title, description: card.description, host: url.hostname } : null
    }
    const recipe = parseSchemaOrgRecipe(decodeHtml(response.data, type), url.href)
    if (!recipe) return null
    const estimated = recipe.per_portion
      ? undefined
      : await estimateRecipe(recipe, async (name) => {
          const food = await service.getByName(user, name)
          return food && food.name.toLowerCase() === name.toLowerCase() ? food : null
        })
    return {
      title: recipe.title,
      host: url.hostname,
      ingredients: recipe.ingredients,
      servings: recipe.servings,
      nutrients: recipe.per_portion ?? estimated,
      estimated: !!estimated,
    }
  } finally {
    active.delete(user)
  }
}

async function fetchPage(url: URL) {
  const response = await safeFetchGet<Buffer>(url.href, {
    responseType: 'arraybuffer',
    decompress: false,
    headers: { Accept: 'text/html,application/xhtml+xml', 'Accept-Encoding': 'identity' },
    signal: AbortSignal.timeout(6000),
  })
  const type = String(response.headers['content-type'] ?? '')
  if (
    response.status !== 200 ||
    !/^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(type) ||
    (response.headers['content-encoding'] ?? 'identity') !== 'identity'
  ) {
    return null
  }
  return { response, type }
}

function publicPageUrl(raw: string) {
  const url = URL.parse(raw)
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password) return null
  url.hash = ''
  return url
}
