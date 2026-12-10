// Tiny i18n: English strings are the keys; German is used when the browser language is German.

import { de } from './de'

export type Lang = 'en' | 'de'

export const locale = typeof navigator !== 'undefined' ? navigator.language : 'en'
export const lang: Lang = locale.toLowerCase().startsWith('de') ? 'de' : 'en'

/** A string in a given language, e.g. for notifications the server sends to the other parent. */
export function tr(to: Lang, key: string, vars?: Record<string, string | number>): string {
  let s = (to === 'de' ? de[key] : undefined) ?? key
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v))
  return s
}

export const t = (key: string, vars?: Record<string, string | number>): string => tr(lang, key, vars)
