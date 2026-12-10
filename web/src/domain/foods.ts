// Foods tried and the common-allergen checklist, from the solids entries. All pure.

import { readSolids, type SolidsReaction } from './payloads'
import { normalize } from './rules'
import { ms, type BabyEvent } from './types'

export interface FoodEntry {
  /** Spelling of the first entry. */
  name: string
  key: string
  first: number
  last: number
  count: number
  /** Reactions other than "none", with when they happened. */
  reactions: { reaction: SolidsReaction; at: number }[]
}

/** Reactions that may point to an intolerance or allergy. */
export const CONCERNING: SolidsReaction[] = ['rash', 'vomited']

/** Every food in the solids entries, most recently first tried first. */
export function foodsTried(events: BabyEvent[]): FoodEntry[] {
  const byKey = new Map<string, FoodEntry>()
  const solids = events.filter((e) => !e.deletedAt && e.type === 'solids').sort((a, b) => ms(a.startedAt) - ms(b.startedAt))
  for (const e of solids) {
    const p = readSolids(e.payload), at = ms(e.startedAt)
    for (const food of p.foods) {
      const key = normalize(food)
      if (!key) continue
      let f = byKey.get(key)
      if (!f) byKey.set(key, (f = { name: food.trim(), key, first: at, last: at, count: 0, reactions: [] }))
      f.count++
      f.last = at
      if (p.reaction !== 'none' && p.reaction !== 'liked') f.reactions.push({ reaction: p.reaction, at })
    }
  }
  return [...byKey.values()].sort((a, b) => b.first - a.first)
}

export type AllergenKey = 'peanut' | 'egg' | 'milk' | 'wheat' | 'treeNuts' | 'soy' | 'sesame' | 'fish' | 'shellfish'

/**
 * Common food allergens for babies, with English and German words that count as trying them. Words of four
 * letters or more also match inside compounds ("Erdnussmus", "Weizengrieß"); shorter ones only as whole words.
 */
export const ALLERGENS: { key: AllergenKey; words: string[] }[] = [
  { key: 'peanut', words: ['peanut', 'erdnuss', 'erdnusse'] },
  { key: 'egg', words: ['egg', 'eggs', 'ei', 'eier', 'eigelb', 'eiweiss', 'eiweiß', 'ruhrei', 'omelett', 'omelette'] },
  { key: 'milk', words: ['cow milk', 'cows milk', 'yogurt', 'yoghurt', 'joghurt', 'cheese', 'kase', 'quark', 'kuhmilch', 'butter', 'cream', 'sahne', 'frischkase'] },
  { key: 'wheat', words: ['wheat', 'weizen', 'bread', 'brot', 'pasta', 'nudel', 'gries', 'grieß', 'couscous', 'dinkel', 'spelt'] },
  { key: 'treeNuts', words: ['almond', 'mandel', 'cashew', 'hazelnut', 'haselnuss', 'walnut', 'walnuss', 'pistachio', 'pistazie', 'pecan'] },
  { key: 'soy', words: ['soy', 'soya', 'soja', 'tofu', 'edamame'] },
  { key: 'sesame', words: ['sesame', 'sesam', 'tahini', 'tahin', 'hummus'] },
  { key: 'fish', words: ['fish', 'fisch', 'salmon', 'lachs', 'cod', 'kabeljau', 'tuna', 'thunfisch', 'forelle', 'trout'] },
  { key: 'shellfish', words: ['shrimp', 'prawn', 'garnele', 'krabbe', 'crab', 'lobster', 'hummer', 'mussel', 'muschel'] },
]

export function matchesAllergen(foodKey: string, words: string[]): boolean {
  const tokens = foodKey.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  return words.some((w) => {
    if (w.includes(' ')) return foodKey.includes(w)
    if (w.length < 4) return tokens.includes(w)
    // Not "peanut" inside "peanut butter" for milk's "butter": only whole tokens for words that are also
    // part of other allergens' compounds.
    if (w === 'butter') return tokens.includes(w) && !tokens.some((t) => t.includes('nuss') || t.includes('nut'))
    return tokens.some((t) => t.includes(w))
  })
}

export interface AllergenStatus {
  key: AllergenKey
  foods: FoodEntry[]
  /** First time any matching food was given. */
  first: number | null
  /** Times given in total. */
  count: number
  concerning: boolean
}

export function allergenChecklist(foods: FoodEntry[]): AllergenStatus[] {
  return ALLERGENS.map(({ key, words }) => {
    const matched = foods.filter((f) => matchesAllergen(f.key, words))
    return {
      key,
      foods: matched,
      first: matched.length ? Math.min(...matched.map((f) => f.first)) : null,
      count: matched.reduce((n, f) => n + f.count, 0),
      concerning: matched.some((f) => f.reactions.some((r) => CONCERNING.includes(r.reaction))),
    }
  })
}
