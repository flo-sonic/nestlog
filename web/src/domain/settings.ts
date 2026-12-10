// Shared baby settings (babies.settings) and personal preferences (members.prefs), both stored as JSON.
// Readers are lenient like the payload readers: unknown or missing values fall back to defaults.

import { MEDICATION_UNITS, type MedicationUnit } from './payloads'
import { EVENT_TYPES, type BabyEvent, type EventType } from './types'

/** A medication the family gives regularly, with the dosing rules from the leaflet or the paediatrician. */
export interface MedicationDef {
  id: string
  name: string
  /** Usual dose, prefilled when logging. */
  dose: number | null
  unit: MedicationUnit
  /** Minimum hours between two doses. */
  intervalH: number
  /** Maximum doses within any 24 hours, if there is one. */
  maxPer24h: number | null
  /** Send a notification when the next dose is possible. */
  remind: boolean
}

export interface BabySettings {
  medications: MedicationDef[]
  /** Usual bottle amounts in ml, shown as one-tap buttons. */
  bottlePresets: number[]
  /** Remind when this many hours have passed since the last feed; null = off. */
  feedReminderH: number | null
}

export type NotifyKind = 'partner' | 'timer' | 'feed' | 'medication' | 'checkup'
export const NOTIFY_KINDS: NotifyKind[] = ['partner', 'timer', 'feed', 'medication', 'checkup']

export interface MemberPrefs {
  /** Buttons on the Today screen, in order (the last button is always "More"). */
  quickButtons: EventType[]
  notify: Record<NotifyKind, boolean>
  /** No notifications between these local times ("22:00"–"06:30"); null = always. */
  quietFrom: string | null
  quietTo: string | null
  /** The phone's time zone, so the server can tell what "22:00" means. */
  timeZone: string | null
}

export const QUICK_MAX = 7
export const DEFAULT_QUICK: EventType[] = ['breastfeed', 'bottle', 'sleep', 'diaper', 'solids', 'pump', 'medication']
export const DEFAULT_BOTTLE_PRESETS = [60, 90, 120, 150, 180]

type Raw = Record<string, unknown> | null | undefined

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)

function readMedicationDef(r: Raw): MedicationDef | null {
  const name = typeof r?.name === 'string' ? r.name.trim() : ''
  const intervalH = num(r?.intervalH)
  if (!name || intervalH == null || intervalH <= 0) return null
  const max = num(r?.maxPer24h)
  const dose = num(r?.dose)
  const unit = typeof r?.unit === 'string' && (MEDICATION_UNITS as readonly string[]).includes(r.unit) ? (r.unit as MedicationUnit) : 'ml'
  return {
    id: typeof r?.id === 'string' && r.id ? r.id : name.toLowerCase(),
    name, dose: dose != null && dose > 0 ? dose : null, unit, intervalH,
    maxPer24h: max != null && max >= 1 ? Math.round(max) : null,
    remind: r?.remind === true,
  }
}

export function readBabySettings(r: Raw): BabySettings {
  const meds = Array.isArray(r?.medications) ? (r!.medications as Raw[]).map(readMedicationDef).filter((m): m is MedicationDef => !!m) : []
  const presets = Array.isArray(r?.bottlePresets)
    ? [...new Set((r!.bottlePresets as unknown[]).map(num).filter((n): n is number => n != null && n > 0 && n < 1000))].sort((a, b) => a - b)
    : DEFAULT_BOTTLE_PRESETS
  const feed = num(r?.feedReminderH)
  return { medications: meds, bottlePresets: presets, feedReminderH: feed != null && feed > 0 ? feed : null }
}

export function readMemberPrefs(r: Raw): MemberPrefs {
  const quick = Array.isArray(r?.quickButtons)
    ? [...new Set((r!.quickButtons as unknown[]).filter((x): x is EventType => typeof x === 'string' && (EVENT_TYPES as readonly string[]).includes(x)))].slice(0, QUICK_MAX)
    : DEFAULT_QUICK
  const n = (r?.notify ?? {}) as Record<string, unknown>
  // Everything is on by default except feed reminders, which also need an interval in the shared settings.
  const notify = Object.fromEntries(NOTIFY_KINDS.map((k) => [k, typeof n[k] === 'boolean' ? n[k] : true])) as Record<NotifyKind, boolean>
  return {
    quickButtons: quick,
    notify,
    quietFrom: isTime(r?.quietFrom) ? r!.quietFrom as string : null,
    quietTo: isTime(r?.quietTo) ? r!.quietTo as string : null,
    timeZone: typeof r?.timeZone === 'string' ? r.timeZone : null,
  }
}

/** Whether `at` falls in the quiet hours, read in the member's time zone. Windows may cross midnight. */
export function inQuietHours(p: Pick<MemberPrefs, 'quietFrom' | 'quietTo' | 'timeZone'>, at: number): boolean {
  if (!p.quietFrom || !p.quietTo || p.quietFrom === p.quietTo) return false
  let hm: string
  try {
    hm = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: p.timeZone ?? undefined }).format(at)
  } catch {
    return false
  }
  return p.quietFrom < p.quietTo ? hm >= p.quietFrom && hm < p.quietTo : hm >= p.quietFrom || hm < p.quietTo
}

/** The bottle amounts to offer: the saved presets plus the last amount logged, if different. */
export function bottleChoices(settings: BabySettings, events: BabyEvent[]): number[] {
  const last = events.find((e) => !e.deletedAt && e.type === 'bottle')?.amountMl
  const list = [...settings.bottlePresets]
  if (last && !list.includes(last)) list.push(last)
  return list.sort((a, b) => a - b)
}
