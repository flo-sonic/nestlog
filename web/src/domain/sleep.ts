// Sleep: age-based wake windows adjusted to the logged pattern, the next-sleep prediction, and the
// night/day split used by the weekly report and the paediatrician PDF. All pure.

import { sleepIntervals } from './payloads'
import { addDays, startOfDay } from './rules'
import { ms, type BabyEvent } from './types'

const MIN = 60_000
const DAY = 86_400_000

// ---------------------------------------------------------------------------------------------
// Wake windows

/** Typical wake windows by age (common paediatric sleep guidance), in minutes. `upTo` is the age in days. */
export const WAKE_WINDOWS: { upTo: number; min: number; max: number }[] = [
  { upTo: 28, min: 35, max: 60 },
  { upTo: 56, min: 60, max: 90 },
  { upTo: 91, min: 75, max: 105 },
  { upTo: 122, min: 90, max: 120 },
  { upTo: 152, min: 105, max: 135 },
  { upTo: 213, min: 120, max: 180 },
  { upTo: 304, min: 150, max: 210 },
  { upTo: 426, min: 180, max: 240 },
  { upTo: 548, min: 240, max: 330 },
  { upTo: 730, min: 300, max: 360 },
  { upTo: Infinity, min: 330, max: 420 },
]

export function ageWakeWindow(ageDays: number): { min: number; max: number } {
  const row = WAKE_WINDOWS.find((w) => ageDays < w.upTo) ?? WAKE_WINDOWS[WAKE_WINDOWS.length - 1]
  return { min: row.min * MIN, max: row.max * MIN }
}

/** Night sleep is anything inside 19:00–07:00; this is also when we stop predicting naps. */
export const NIGHT_START_HOUR = 19
export const NIGHT_END_HOUR = 7

const atHour = (day: number, h: number) => {
  const d = new Date(day)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h).getTime()
}
const isDaytime = (t: number) => {
  const h = new Date(t).getHours()
  return h >= NIGHT_END_HOUR && h < NIGHT_START_HOUR
}

/** Daytime wake windows (end of one sleep to the start of the next) from finished sleeps since `since`. */
export function observedWakeWindows(events: BabyEvent[], since: number): number[] {
  const sleeps = events
    .filter((e) => !e.deletedAt && e.type === 'sleep' && e.endedAt)
    .sort((a, b) => ms(a.startedAt) - ms(b.startedAt))
  const out: number[] = []
  for (let i = 1; i < sleeps.length; i++) {
    const woke = ms(sleeps[i - 1].endedAt!), slept = ms(sleeps[i].startedAt)
    if (woke < since || !isDaytime(woke) || !isDaytime(slept)) continue
    const gap = slept - woke
    if (gap > 10 * MIN && gap < 8 * 60 * MIN) out.push(gap)
  }
  return out
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

export interface WakeWindow {
  /** The window we predict with. */
  ms: number
  /** Age-based range it was derived from. */
  min: number
  max: number
  /** Number of logged windows from the last 7 days that went into it (0 = age only). */
  samples: number
}

/** Logged windows needed for the personal pattern to count fully. */
export const FULL_WEIGHT_SAMPLES = 10

/**
 * Starts at the middle of the age range and moves towards the median of the last 7 days' logged wake
 * windows, by more the more windows there are. Stays within 75–125 % of the age range.
 */
export function wakeWindow(ageDays: number, events: BabyEvent[], now = Date.now()): WakeWindow {
  const { min, max } = ageWakeWindow(ageDays)
  const base = (min + max) / 2
  const seen = observedWakeWindows(events, now - 7 * DAY)
  if (!seen.length) return { ms: base, min, max, samples: 0 }
  const weight = Math.min(1, seen.length / FULL_WEIGHT_SAMPLES)
  const blended = base + (median(seen) - base) * weight
  return { ms: Math.min(max * 1.25, Math.max(min * 0.75, blended)), min, max, samples: seen.length }
}

// ---------------------------------------------------------------------------------------------
// Prediction

export interface SleepPrediction {
  /** Predicted start of the next sleep. */
  at: number
  /** ±15 minutes around it. */
  from: number
  to: number
  /** When the baby woke up (end of the last sleep). */
  awakeSince: number
  window: WakeWindow
  /** The prediction falls into the evening, so it's likely bedtime rather than a nap. */
  bedtime: boolean
}

/**
 * The next sleep: last wake-up + wake window. Recalculated whenever a sleep ends, because the anchor is
 * always the most recent wake-up. Null while asleep, before any sleep is logged, or when the last wake-up
 * is more than a day ago (the log has a gap).
 */
export function predictNextSleep(ageDays: number, events: BabyEvent[], now = Date.now()): SleepPrediction | null {
  const sleeps = events.filter((e) => !e.deletedAt && e.type === 'sleep')
  if (sleeps.some((e) => e.isRunning)) return null
  const ends = sleeps.filter((e) => e.endedAt).map((e) => ms(e.endedAt!))
  if (!ends.length) return null
  const awakeSince = Math.max(...ends)
  if (now - awakeSince > DAY) return null
  const window = wakeWindow(ageDays, events, now)
  const at = awakeSince + window.ms
  const h = new Date(at).getHours()
  return { at, from: at - 15 * MIN, to: at + 15 * MIN, awakeSince, window, bedtime: h >= NIGHT_START_HOUR - 1 || h < NIGHT_END_HOUR }
}

// ---------------------------------------------------------------------------------------------
// Night and day sleep

const overlap = ([a, b]: [number, number], from: number, to: number) => Math.max(0, Math.min(b, to) - Math.max(a, from))

export interface SleepSplit {
  /** Sleep during the night that starts on this day's evening (19:00 to 07:00 next morning). */
  nightMs: number
  /** Sleep between 07:00 and 19:00 on this day. */
  dayMs: number
  /** Sleeps starting between 07:00 and 19:00. */
  naps: number
  /** Longest stretch without a waking that overlaps the night. */
  longestNightMs: number
  /** Whether any sleep was logged that day or night (to tell "no data" from "no sleep"). */
  logged: boolean
}

export function sleepSplit(day: number, events: BabyEvent[], now = Date.now()): SleepSplit {
  const d = startOfDay(day)
  const dayFrom = atHour(d, NIGHT_END_HOUR), dayTo = atHour(d, NIGHT_START_HOUR)
  const nightFrom = dayTo, nightTo = atHour(addDays(d, 1), NIGHT_END_HOUR)
  const s: SleepSplit = { nightMs: 0, dayMs: 0, naps: 0, longestNightMs: 0, logged: false }
  for (const e of events) {
    if (e.deletedAt || e.type !== 'sleep') continue
    for (const iv of sleepIntervals(e, now)) {
      const night = overlap(iv, nightFrom, nightTo), daytime = overlap(iv, dayFrom, dayTo)
      if (night || daytime) s.logged = true
      s.nightMs += night
      s.dayMs += daytime
      if (night) s.longestNightMs = Math.max(s.longestNightMs, iv[1] - iv[0])
    }
    const t0 = ms(e.startedAt)
    if (t0 >= dayFrom && t0 < dayTo) s.naps++
  }
  return s
}
