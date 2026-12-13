// Duplicate detection, day totals, the Today header, and timer thresholds. All pure.

import {
  diaperKindOf, isDirty, isWet, lastSide, openPause, otherSide, readBreastfeed, readMedication, readMilestone, readSleep, readTooth, sleepIntervals,
  type Side,
} from './payloads'
import { eventEnd, isFeed, ms, type BabyEvent } from './types'

// ---------------------------------------------------------------------------------------------
// Duplicates

export interface DuplicateMatch {
  candidate: BabyEvent
  existing: BabyEvent
  severity: 'warning' | 'strong'
}

export const WINDOWS = { feed: 10 * 60_000, diaper: 5 * 60_000, temperature: 5 * 60_000, medication: 4 * 3_600_000 }

const sameLocalDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()
export const normalize = (s: string) => s.trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

function severity(a: BabyEvent, b: BabyEvent, now: number): DuplicateMatch['severity'] | null {
  const gap = Math.abs(ms(a.startedAt) - ms(b.startedAt))
  switch (a.type) {
    case 'bottle':
    case 'breastfeed':
    case 'solids':
      return gap <= WINDOWS.feed ? 'warning' : null
    case 'diaper':
      return diaperKindOf(a) === diaperKindOf(b) && gap <= WINDOWS.diaper ? 'warning' : null
    case 'sleep':
      return ms(a.startedAt) < eventEnd(b, now) && ms(b.startedAt) < eventEnd(a, now) ? 'warning' : null
    case 'temperature':
      return gap <= WINDOWS.temperature ? 'warning' : null
    case 'growth':
      return sameLocalDay(ms(a.startedAt), ms(b.startedAt)) ? 'warning' : null
    case 'medication': {
      const na = normalize(readMedication(a.payload).name), nb = normalize(readMedication(b.payload).name)
      return na && na === nb && gap <= WINDOWS.medication ? 'strong' : null
    }
    // A tooth comes through once, and a milestone is a first; "other" milestones can be anything.
    case 'tooth':
      return readTooth(a.payload).tooth === readTooth(b.payload).tooth ? 'warning' : null
    case 'milestone': {
      const ma = readMilestone(a.payload).milestone
      return ma !== 'other' && ma === readMilestone(b.payload).milestone ? 'warning' : null
    }
    default:
      return null
  }
}

/** Likely duplicates of `candidate` among `recent`, closest first. Deleted events and itself are ignored. */
export function findDuplicates(candidate: BabyEvent, recent: BabyEvent[], now = Date.now()): DuplicateMatch[] {
  const t = ms(candidate.startedAt)
  return recent
    .filter((e) => e.id !== candidate.id && !e.deletedAt && e.type === candidate.type)
    .flatMap((existing) => {
      const s = severity(candidate, existing, now)
      return s ? [{ candidate, existing, severity: s }] : []
    })
    .sort((x, y) => Math.abs(ms(x.existing.startedAt) - t) - Math.abs(ms(y.existing.startedAt) - t))
}

export const pairKey = (a: string, b: string) => [a, b].sort().join('|')

// ---------------------------------------------------------------------------------------------
// Day totals

export interface DaySummary {
  dayStart: number
  sleepMs: number
  breastfeedCount: number
  breastfeedMs: number
  bottleCount: number
  bottleMl: number
  solidsCount: number
  pumpMl: number
  diaperCount: number
  wetDiapers: number
  dirtyDiapers: number
  feedCount: number
}

/** Local midnight; `new Date(y, m, d)` handles 23- and 25-hour DST days. */
export function startOfDay(t: number): number {
  const d = new Date(t)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}
export function addDays(dayStart: number, n: number): number {
  const d = new Date(dayStart)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime()
}

/**
 * Totals for one day of the device's current calendar. Sleep across midnight counts towards each day by
 * the time inside it, without the wakings; everything else counts on the day it started.
 */
export function daySummary(day: number, events: BabyEvent[], now = Date.now()): DaySummary {
  const start = startOfDay(day), end = addDays(start, 1)
  const s: DaySummary = {
    dayStart: start, sleepMs: 0, breastfeedCount: 0, breastfeedMs: 0, bottleCount: 0, bottleMl: 0,
    solidsCount: 0, pumpMl: 0, diaperCount: 0, wetDiapers: 0, dirtyDiapers: 0, feedCount: 0,
  }
  for (const e of events) {
    if (e.deletedAt) continue
    const t0 = ms(e.startedAt)
    if (e.type === 'sleep') {
      for (const [a, b] of sleepIntervals(e, now)) s.sleepMs += Math.max(0, Math.min(b, end) - Math.max(a, start))
      continue
    }
    if (t0 < start || t0 >= end) continue
    switch (e.type) {
      case 'breastfeed': s.breastfeedCount++; s.breastfeedMs += Math.max(0, eventEnd(e, now) - t0); break
      case 'bottle': s.bottleCount++; s.bottleMl += e.amountMl; break
      case 'solids': s.solidsCount++; break
      case 'pump': s.pumpMl += e.amountMl; break
      case 'diaper': {
        s.diaperCount++
        const k = diaperKindOf(e)
        if (isWet(k)) s.wetDiapers++
        if (isDirty(k)) s.dirtyDiapers++
        break
      }
    }
  }
  s.feedCount = s.breastfeedCount + s.bottleCount
  return s
}

// ---------------------------------------------------------------------------------------------
// Today header

export interface TodayStatus {
  lastFeed: BabyEvent | null
  /** Also set while the sleep is paused for a waking. */
  runningSleep: BabyEvent | null
  /** Start of the current stretch of sleep (after the last waking); null while awake. */
  asleepSince: number | null
  /** End of the last sleep, or the start of the current waking. */
  awakeSince: number | null
  lastDiaper: BabyEvent | null
  nextSide: Side | null
}

export function todayStatus(events: BabyEvent[]): TodayStatus {
  const visible = events.filter((e) => !e.deletedAt).sort((a, b) => ms(b.startedAt) - ms(a.startedAt))
  const runningSleep = visible.find((e) => e.type === 'sleep' && e.isRunning) ?? null
  const ends = visible.filter((e) => e.type === 'sleep' && e.endedAt).map((e) => ms(e.endedAt!))
  const lastFeedEvent = visible.find((e) => e.type === 'breastfeed')
  const side = lastFeedEvent ? lastSide(readBreastfeed(lastFeedEvent.payload)) : null
  const waking = runningSleep ? openPause(runningSleep) : null
  const lastWaking = runningSleep ? readSleep(runningSleep.payload).pauses.at(-1) : undefined
  return {
    lastFeed: visible.find((e) => isFeed(e.type)) ?? null,
    runningSleep,
    asleepSince: runningSleep && !waking ? ms(lastWaking?.end ?? runningSleep.startedAt) : null,
    awakeSince: waking ? ms(waking.start) : runningSleep || !ends.length ? null : Math.max(...ends),
    lastDiaper: visible.find((e) => e.type === 'diaper') ?? null,
    nextSide: side ? otherSide(side) : null,
  }
}

// ---------------------------------------------------------------------------------------------
// Timers

export const FEED_LIMIT = 60 * 60_000
export const SLEEP_LIMIT = 14 * 3_600_000

/** True for a feed over 60 minutes or a sleep over 14 hours ("Still feeding?"). */
export function isForgotten(e: BabyEvent, now = Date.now()): boolean {
  if (!e.isRunning) return false
  const elapsed = now - ms(e.startedAt)
  if (e.type === 'breastfeed') return elapsed > FEED_LIMIT
  if (e.type === 'sleep') return elapsed > SLEEP_LIMIT
  return false
}

// ---------------------------------------------------------------------------------------------
// Diff for the revision list

export interface FieldChange { field: string; old: unknown; new: unknown }

export function changes(before: BabyEvent, after: BabyEvent): FieldChange[] {
  const out: FieldChange[] = []
  const add = (field: string, a: unknown, b: unknown) => {
    if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) out.push({ field, old: a ?? null, new: b ?? null })
  }
  add('startedAt', before.startedAt, after.startedAt)
  add('endedAt', before.endedAt, after.endedAt)
  add('amountMl', before.amountMl, after.amountMl)
  add('note', before.note, after.note)
  const keys = [...new Set([...Object.keys(before.payload), ...Object.keys(after.payload)])].sort()
  for (const k of keys) add(`payload.${k}`, before.payload[k], after.payload[k])
  return out
}
