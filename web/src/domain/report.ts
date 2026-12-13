// Data for the paediatrician report: sleep and feeds per day for a chosen period (the last 14 complete days
// by default), growth measurements with WHO percentiles, temperatures, symptoms, medication and vaccinations given,
// and the milestones and teeth so far. All pure; the PDF is drawn in ui/pdf.ts.

import { ageDays, measureValue, MEASURES, percentile, type LmsTable, type Measure } from './growth'
import { isFever } from './charts'
import { milestones, teeth } from './development'
import {
  readGrowth, readMedication, readMilestone, readSymptom, readTemperature, readVaccination, type MedicationPayload, type MilestonePayload,
  type SymptomPayload, type TemperatureMethod, type VaccinationPayload,
} from './payloads'
import { addDays, daySummary, startOfDay } from './rules'
import { sleepSplit } from './sleep'
import { ms, type Baby, type BabyEvent } from './types'

export const REPORT_DAYS = 14

export interface ReportDay {
  day: number
  /** False when nothing at all was logged that day (shown as a dash, left out of the averages). */
  logged: boolean
  nightMs: number
  dayMs: number
  naps: number
  breastfeeds: number
  bottles: number
  bottleMl: number
  solids: number
  wet: number
  dirty: number
}

export interface ReportGrowth {
  at: number
  ageDays: number
  values: Record<Measure, { value: number; percentile: number | null } | null>
  source: string
}

export interface Report {
  from: number
  to: number
  days: ReportDay[]
  /** Daily averages over the logged days. */
  average: Omit<ReportDay, 'day' | 'logged'> | null
  growth: ReportGrowth[]
  /** Medication grouped by name, dose and unit (a daily vitamin D is one line, not fourteen). */
  medication: { payload: MedicationPayload; count: number; first: number; last: number; by: string[] }[]
  /** Temperatures in the period, oldest first. */
  temperatures: { at: number; celsius: number; method: TemperatureMethod; fever: boolean }[]
  vaccinations: { at: number; payload: VaccinationPayload }[]
  /** Symptoms in the period, oldest first. */
  symptoms: { at: number; payload: SymptomPayload; note: string | null }[]
  /** Every milestone so far, regardless of the period, oldest first. */
  milestones: { at: number; payload: MilestonePayload }[]
  /** Teeth so far, regardless of the period. */
  teeth: { count: number; first: number | null }
}

/** Periods offered in the app; any length from 1 to MAX_REPORT_DAYS works. */
export const REPORT_PERIODS = [7, 14, 30] as const
export const MAX_REPORT_DAYS = 92

/** Most recent measurements included regardless of the period, since they're taken weeks apart. */
export const REPORT_GROWTH = 6

/**
 * `period` complete days ending with the day `lastDay` falls on (default: yesterday, since today isn't over).
 */
export function buildReport(baby: Baby, events: BabyEvent[], now = Date.now(), tables: Record<Measure, LmsTable> | null = null,
                            period = REPORT_DAYS, lastDay = addDays(startOfDay(now), -1)): Report {
  const visible = events.filter((e) => !e.deletedAt)
  const count = Math.max(1, Math.min(MAX_REPORT_DAYS, Math.round(period)))
  const to = startOfDay(lastDay)
  const from = addDays(to, -(count - 1))

  const days: ReportDay[] = Array.from({ length: count }, (_, i) => {
    const day = addDays(from, i), next = addDays(day, 1)
    const s = daySummary(day, visible, now), sl = sleepSplit(day, visible, now)
    return {
      day,
      logged: sl.logged || visible.some((e) => ms(e.startedAt) >= day && ms(e.startedAt) < next),
      nightMs: sl.nightMs, dayMs: sl.dayMs, naps: sl.naps,
      breastfeeds: s.breastfeedCount, bottles: s.bottleCount, bottleMl: s.bottleMl, solids: s.solidsCount,
      wet: s.wetDiapers, dirty: s.dirtyDiapers,
    }
  })

  const logged = days.filter((d) => d.logged)
  const avg = (k: keyof Omit<ReportDay, 'day' | 'logged'>) => logged.reduce((a, d) => a + d[k], 0) / logged.length
  const average = logged.length ? {
    nightMs: avg('nightMs'), dayMs: avg('dayMs'), naps: avg('naps'), breastfeeds: avg('breastfeeds'), bottles: avg('bottles'),
    bottleMl: avg('bottleMl'), solids: avg('solids'), wet: avg('wet'), dirty: avg('dirty'),
  } : null

  const growth = visible
    .filter((e) => e.type === 'growth')
    .sort((a, b) => ms(b.startedAt) - ms(a.startedAt))
    .slice(0, REPORT_GROWTH)
    .reverse()
    .map((e): ReportGrowth => {
      const p = readGrowth(e.payload), age = ageDays(baby.birthDate, ms(e.startedAt))
      const values = Object.fromEntries(MEASURES.map((m) => {
        const value = measureValue(p, m)
        return [m, value == null ? null : { value, percentile: tables ? percentile(value, m, baby.sex, age, tables) : null }]
      })) as ReportGrowth['values']
      return { at: ms(e.startedAt), ageDays: age, values, source: p.source }
    })

  const end = addDays(to, 1)
  const medication: Report['medication'] = []
  for (const e of visible.filter((x) => x.type === 'medication').sort((a, b) => ms(a.startedAt) - ms(b.startedAt))) {
    const at = ms(e.startedAt)
    if (at < from || at >= end) continue
    const payload = readMedication(e.payload)
    const key = (p: MedicationPayload) => `${p.name.trim().toLowerCase()}|${p.dose}|${p.unit}`
    const group = medication.find((g) => key(g.payload) === key(payload))
    if (!group) medication.push({ payload, count: 1, first: at, last: at, by: [e.createdBy] })
    else {
      group.count++
      group.last = at
      if (!group.by.includes(e.createdBy)) group.by.push(e.createdBy)
    }
  }

  const inPeriod = (e: BabyEvent) => ms(e.startedAt) >= from && ms(e.startedAt) < end
  const byTime = (a: BabyEvent, b: BabyEvent) => ms(a.startedAt) - ms(b.startedAt)
  const temperatures = visible.filter((e) => e.type === 'temperature' && inPeriod(e)).sort(byTime).map((e) => {
    const p = readTemperature(e.payload)
    return { at: ms(e.startedAt), celsius: p.celsius, method: p.method, fever: isFever(p.celsius) }
  })
  const vaccinations = visible.filter((e) => e.type === 'vaccination' && inPeriod(e)).sort(byTime)
    .map((e) => ({ at: ms(e.startedAt), payload: readVaccination(e.payload) }))

  const symptoms = visible.filter((e) => e.type === 'symptom' && inPeriod(e)).sort(byTime)
    .map((e) => ({ at: ms(e.startedAt), payload: readSymptom(e.payload), note: e.note }))
  const firsts = milestones(visible)
  const reached = [...firsts.reached.values(), ...firsts.other].sort(byTime)
    .map((e) => ({ at: ms(e.startedAt), payload: readMilestone(e.payload) }))
  const toothTimes = [...teeth(visible).values()].map((e) => ms(e.startedAt))

  return {
    from, to, days, average, growth, medication, temperatures, vaccinations, symptoms, milestones: reached,
    teeth: { count: toothTimes.length, first: toothTimes.length ? Math.min(...toothTimes) : null },
  }
}
