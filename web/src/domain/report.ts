// Data for the one-page paediatrician report: the last 14 complete days of sleep and feeds, growth
// measurements with WHO percentiles, and medication given. All pure; the PDF is drawn in ui/pdf.ts.

import { ageDays, measureValue, MEASURES, percentile, type LmsTable, type Measure } from './growth'
import { readGrowth, readMedication, type MedicationPayload } from './payloads'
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
}

/** Most recent measurements included regardless of the period, since they're taken weeks apart. */
export const REPORT_GROWTH = 6

export function buildReport(baby: Baby, events: BabyEvent[], now = Date.now(), tables: Record<Measure, LmsTable> | null = null): Report {
  const visible = events.filter((e) => !e.deletedAt)
  const to = addDays(startOfDay(now), -1)
  const from = addDays(to, -(REPORT_DAYS - 1))

  const days: ReportDay[] = Array.from({ length: REPORT_DAYS }, (_, i) => {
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

  return { from, to, days, average, growth, medication }
}
