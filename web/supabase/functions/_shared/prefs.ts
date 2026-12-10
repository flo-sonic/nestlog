// Server-side reading of members.prefs: which notifications a person wants and their quiet hours.
// Mirrors readMemberPrefs / inQuietHours in src/domain/settings.ts (edge functions can't import app code).

export type NotifyKind = 'partner' | 'timer' | 'feed' | 'medication' | 'checkup'

type Raw = Record<string, unknown> | null | undefined

const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)

/** Everything is on unless turned off. */
export function wants(prefs: Raw, kind: NotifyKind): boolean {
  const n = (prefs?.notify ?? {}) as Record<string, unknown>
  return n[kind] !== false
}

export function inQuietHours(prefs: Raw, at = Date.now()): boolean {
  const from = prefs?.quietFrom, to = prefs?.quietTo
  if (!isTime(from) || !isTime(to) || from === to) return false
  let hm: string
  try {
    const tz = typeof prefs?.timeZone === 'string' ? prefs.timeZone : undefined
    hm = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }).format(at)
  } catch {
    return false
  }
  return from < to ? hm >= from && hm < to : hm >= from || hm < to
}
