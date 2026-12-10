// Weekly pattern report: daily averages of the last 7 complete days compared with the 7 days before.
// "Night sleep down 40 min vs last week". All pure.

import { addDays, daySummary, startOfDay } from './rules'
import { NIGHT_END_HOUR, sleepSplit } from './sleep'
import { ms, type BabyEvent } from './types'

export type MetricKey = 'nightSleep' | 'daySleep' | 'longestStretch' | 'naps' | 'feeds' | 'bottleMl' | 'breastfeedMin' | 'diapers'
export type MetricUnit = 'duration' | 'ml' | 'count' | 'minutes'

export interface Metric {
  key: MetricKey
  unit: MetricUnit
  /** Daily averages; null when there were fewer than MIN_DAYS days with data. */
  thisWeek: number | null
  lastWeek: number | null
  /** thisWeek − lastWeek, when both exist. */
  delta: number | null
  /** The change is big enough to mention. */
  notable: boolean
}

export interface WeeklyReport {
  /** First and last day (local midnight) of each period. */
  thisWeek: [number, number]
  lastWeek: [number, number]
  metrics: Metric[]
}

/** Days with logs a week needs before its average is shown. */
export const MIN_DAYS = 3

const UNITS: Record<MetricKey, MetricUnit> = {
  nightSleep: 'duration', daySleep: 'duration', longestStretch: 'duration', naps: 'count',
  feeds: 'count', bottleMl: 'ml', breastfeedMin: 'minutes', diapers: 'count',
}

/** A change is notable when it is at least this big in absolute terms and at least 5 % (10 % for amounts). */
const THRESHOLDS: Record<MetricKey, { abs: number; rel: number }> = {
  nightSleep: { abs: 15 * 60_000, rel: 0.05 }, daySleep: { abs: 15 * 60_000, rel: 0.05 },
  longestStretch: { abs: 15 * 60_000, rel: 0.05 }, naps: { abs: 0.5, rel: 0.1 },
  feeds: { abs: 1, rel: 0.1 }, bottleMl: { abs: 30, rel: 0.1 }, breastfeedMin: { abs: 10, rel: 0.1 }, diapers: { abs: 1, rel: 0.1 },
}

/** The last complete day: yesterday, or the day before while last night isn't over yet (before 07:00). */
export function lastCompleteDay(now: number): number {
  const today = startOfDay(now)
  const morning = new Date(today).setHours(NIGHT_END_HOUR)
  return addDays(today, now >= morning ? -1 : -2)
}

type Day = Record<MetricKey, number | null>

function dayValues(day: number, events: BabyEvent[], now: number): Day {
  const next = addDays(day, 1)
  const loggedThatDay = events.some((e) => !e.deletedAt && ms(e.startedAt) >= day && ms(e.startedAt) < next)
  const s = daySummary(day, events, now)
  const sl = sleepSplit(day, events, now)
  const ifSleep = (v: number) => (sl.logged ? v : null)
  const ifDay = (v: number) => (loggedThatDay ? v : null)
  return {
    nightSleep: ifSleep(sl.nightMs), daySleep: ifSleep(sl.dayMs), longestStretch: ifSleep(sl.longestNightMs), naps: ifSleep(sl.naps),
    feeds: ifDay(s.feedCount), bottleMl: ifDay(s.bottleMl), breastfeedMin: ifDay(s.breastfeedMs / 60_000), diapers: ifDay(s.diaperCount),
  }
}

function average(days: Day[], key: MetricKey): number | null {
  const xs = days.map((d) => d[key]).filter((v): v is number => v != null)
  return xs.length >= MIN_DAYS ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}

export function weeklyReport(events: BabyEvent[], now = Date.now()): WeeklyReport {
  const end = lastCompleteDay(now)
  const range = (last: number) => Array.from({ length: 7 }, (_, i) => addDays(last, i - 6))
  const thisDays = range(end), lastDays = range(addDays(end, -7))
  const a = thisDays.map((d) => dayValues(d, events, now)), b = lastDays.map((d) => dayValues(d, events, now))
  const bottles = events.some((e) => !e.deletedAt && e.type === 'bottle' && ms(e.startedAt) >= lastDays[0])
  const breastfeeds = events.some((e) => !e.deletedAt && e.type === 'breastfeed' && ms(e.startedAt) >= lastDays[0])

  const metrics = (Object.keys(UNITS) as MetricKey[])
    .filter((key) => (key !== 'bottleMl' || bottles) && (key !== 'breastfeedMin' || breastfeeds))
    .map((key): Metric => {
      const thisWeek = average(a, key), lastWeek = average(b, key)
      const delta = thisWeek != null && lastWeek != null ? thisWeek - lastWeek : null
      const t = THRESHOLDS[key]
      const notable = delta != null && Math.abs(delta) >= t.abs && Math.abs(delta) >= t.rel * Math.max(Math.abs(lastWeek!), 1e-9)
      return { key, unit: UNITS[key], thisWeek, lastWeek, delta, notable }
    })
  return { thisWeek: [thisDays[0], end], lastWeek: [lastDays[0], lastDays[6]], metrics }
}

/** Notable changes, biggest relative change first. */
export function highlights(r: WeeklyReport): Metric[] {
  const rel = (m: Metric) => Math.abs(m.delta!) / Math.max(Math.abs(m.lastWeek!), 1e-9)
  return r.metrics.filter((m) => m.notable).sort((x, y) => rel(y) - rel(x))
}
