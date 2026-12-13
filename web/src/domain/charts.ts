// Data for the Trends charts: daily totals, sleep blocks per day, and the fever curve. All pure.

import { openPause, readMedication, readTemperature, sleepIntervals } from './payloads'
import { addDays, daySummary, startOfDay } from './rules'
import { sleepSplit } from './sleep'
import { eventEnd, ms, type BabyEvent } from './types'

/** Temperatures from here on count as fever (measured rectally; the usual threshold for babies). */
export const FEVER_C = 38
export const HIGH_FEVER_C = 39

export const isFever = (celsius: number) => celsius >= FEVER_C

export interface DayTotals {
  day: number
  /** Something was logged that day. */
  logged: boolean
  /** Night that starts on this day's evening, and day sleep 07:00–19:00 (as in the weekly report and the PDF). */
  nightMs: number
  dayMs: number
  naps: number
  longestNightMs: number
  feeds: number
  breastfeeds: number
  breastfeedMs: number
  bottles: number
  bottleMl: number
  solids: number
  diapers: number
  wet: number
  dirty: number
}

/** One entry per day from `from` (local midnight) for `days` days. */
export function dailyTotals(events: BabyEvent[], from: number, days: number, now = Date.now()): DayTotals[] {
  const visible = events.filter((e) => !e.deletedAt)
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(startOfDay(from), i), next = addDays(day, 1)
    const s = daySummary(day, visible, now), sl = sleepSplit(day, visible, now)
    return {
      day,
      logged: sl.logged || visible.some((e) => ms(e.startedAt) >= day && ms(e.startedAt) < next),
      nightMs: sl.nightMs, dayMs: sl.dayMs, naps: sl.naps, longestNightMs: sl.longestNightMs,
      feeds: s.feedCount, breastfeeds: s.breastfeedCount, breastfeedMs: s.breastfeedMs, bottles: s.bottleCount, bottleMl: s.bottleMl,
      solids: s.solidsCount, diapers: s.diaperCount, wet: s.wetDiapers, dirty: s.dirtyDiapers,
    }
  })
}

export interface Block {
  /** Fractions of the day, 0 = midnight, 1 = next midnight. */
  from: number
  to: number
  running: boolean
}

/** The parts of each sleep that fall on `day` (local), for the 24-hour sleep chart; wakings leave a gap. */
export function sleepBlocks(events: BabyEvent[], day: number, now = Date.now()): Block[] {
  const start = startOfDay(day), end = addDays(start, 1), len = end - start
  return events
    .filter((e) => !e.deletedAt && e.type === 'sleep')
    .flatMap((e) => {
      const asleepNow = e.isRunning && !openPause(e)
      return sleepIntervals(e, now).flatMap(([from, to]) => {
        const a = Math.max(from, start), b = Math.min(to, end)
        return b > a ? [{ from: (a - start) / len, to: (b - start) / len, running: asleepNow && to === eventEnd(e, now) }] : []
      })
    })
    .sort((x, y) => x.from - y.from)
}

/** Times of feeds on `day`, as fractions of the day (dots on the sleep chart). */
export function feedMarks(events: BabyEvent[], day: number): number[] {
  const start = startOfDay(day), end = addDays(start, 1)
  return events
    .filter((e) => !e.deletedAt && (e.type === 'breastfeed' || e.type === 'bottle') && ms(e.startedAt) >= start && ms(e.startedAt) < end)
    .map((e) => (ms(e.startedAt) - start) / (end - start))
}

export interface FeverData {
  readings: { at: number; celsius: number; id: string }[]
  doses: { at: number; name: string; id: string }[]
  max: number | null
}

/** Temperatures and medication doses between `from` and `to`, oldest first. */
export function feverData(events: BabyEvent[], from: number, to: number): FeverData {
  const inRange = events.filter((e) => !e.deletedAt && ms(e.startedAt) >= from && ms(e.startedAt) < to)
    .sort((a, b) => ms(a.startedAt) - ms(b.startedAt))
  const readings = inRange.filter((e) => e.type === 'temperature')
    .map((e) => ({ at: ms(e.startedAt), celsius: readTemperature(e.payload).celsius, id: e.id }))
    .filter((r) => r.celsius > 0)
  const doses = inRange.filter((e) => e.type === 'medication').map((e) => ({ at: ms(e.startedAt), name: readMedication(e.payload).name, id: e.id }))
  return { readings, doses, max: readings.length ? Math.max(...readings.map((r) => r.celsius)) : null }
}
