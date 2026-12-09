// Tiny i18n: English strings are the keys; German is used when the browser language is German.

import { de } from './de'

export const locale = typeof navigator !== 'undefined' ? navigator.language : 'en'
const dict: Record<string, string> | null = locale.toLowerCase().startsWith('de') ? de : null

export function t(key: string, vars?: Record<string, string | number>): string {
  let s = dict?.[key] ?? key
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v))
  return s
}
