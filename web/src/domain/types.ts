// Core types shared by the domain logic, the sync store and the UI.

export const EVENT_TYPES = [
  'sleep', 'breastfeed', 'bottle', 'solids', 'pump', 'diaper', 'growth', 'medication', 'temperature', 'note',
  'vaccination', 'checkup', 'symptom', 'milestone', 'tooth',
] as const
export type EventType = (typeof EVENT_TYPES)[number]

export const isTimed = (t: EventType) => t === 'sleep' || t === 'breastfeed' || t === 'pump'
export const isFeed = (t: EventType) => t === 'breastfeed' || t === 'bottle' || t === 'solids'

export type RevisionAction = 'created' | 'edited' | 'deleted' | 'restored' | 'timerStopped'
export type BabySex = 'female' | 'male'

/** One logged event. Dates are ISO 8601 strings (UTC). */
export interface BabyEvent {
  id: string
  babyId: string
  type: EventType
  startedAt: string
  endedAt: string | null
  isRunning: boolean
  timeZoneId: string | null
  amountMl: number
  payload: Record<string, unknown>
  payloadVersion: number
  note: string | null
  createdAt: string
  createdBy: string
  updatedAt: string
  updatedBy: string
  deletedAt: string | null
  deletedBy: string | null
}

/** An entry in an event's edit trail; `snapshot` is the event before the change (initial state for `created`). */
export interface Revision {
  id: string
  eventId: string
  babyId: string
  action: RevisionAction
  at: string
  by: string
  reason: string | null
  snapshot: BabyEvent | null
}

export interface Baby {
  id: string
  name: string
  birthDate: string // YYYY-MM-DD
  sex: BabySex
  createdAt: string
  /** Shared settings (domain/settings.ts reads them leniently). */
  settings?: Record<string, unknown>
}

/** A caregiver. `userId` is the Supabase auth user ID and the value stamped into createdBy/updatedBy. */
export interface Member {
  babyId: string
  userId: string
  displayName: string
  initials: string
  colorIndex: number
  role: 'owner' | 'parent'
  joinedAt: string
  /** Personal preferences (domain/settings.ts reads them leniently). */
  prefs?: Record<string, unknown>
}

export const PAYLOAD_VERSION = 1

export const ms = (iso: string) => Date.parse(iso)
export const iso = (t: number | Date) => new Date(t).toISOString()

/** End of an event's range: a running timer extends to `now`, a point event has no length. */
export function eventEnd(e: BabyEvent, now = Date.now()): number {
  if (e.endedAt) return ms(e.endedAt)
  return e.isRunning ? Math.max(now, ms(e.startedAt)) : ms(e.startedAt)
}

export class DomainError extends Error {
  constructor(public code: 'timerAlreadyRunning' | 'notATimer' | 'notFound', message: string) {
    super(message)
  }
}
