// WHO Child Growth Standards: LMS tables (daily ages 0 to 1826 days) and percentiles.
// Source: WHO Anthro reference data (weianthro, lenanthro, hcanthro). Weight M is in kg, others in cm.

import type { BabySex } from './types'
import type { GrowthPayload } from './payloads'

export type Measure = 'weight' | 'length' | 'head'
export const MEASURES: Measure[] = ['weight', 'length', 'head']

export interface LMS { l: number; m: number; s: number }
/** Rows indexed by age in days, per sex. */
export type LmsTable = Record<BabySex, LMS[]>

export function parseLmsCsv(text: string): LmsTable {
  const rows: Record<BabySex, [number, LMS][]> = { male: [], female: [] }
  for (const line of text.split(/\r?\n/).slice(1)) {
    const f = line.split(',')
    if (f.length < 5) continue
    const sex: BabySex = f[0] === '1' ? 'male' : 'female'
    rows[sex].push([Number(f[1]), { l: Number(f[2]), m: Number(f[3]), s: Number(f[4]) }])
  }
  const index = (r: [number, LMS][]) => r.sort((a, b) => a[0] - b[0]).map((x) => x[1])
  return { male: index(rows.male), female: index(rows.female) }
}

/** The reference curves drawn on the chart. */
export const CHART_PERCENTILES: [number, number][] = [
  [3, -1.880794], [15, -1.036433], [50, 0], [85, 1.036433], [97, 1.880794],
]

/** Whole local calendar days between birth (YYYY-MM-DD) and a measurement time. */
export function ageDays(birthDate: string, at: number): number {
  const [y, m, d] = birthDate.split('-').map(Number)
  const birth = Date.UTC(y, m - 1, d)
  const t = new Date(at)
  const day = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate())
  return Math.round((day - birth) / 86_400_000)
}

export function rawZ(x: number, { l, m, s }: LMS): number {
  if (Math.abs(l) < 1e-12) return Math.log(x / m) / s
  return (Math.pow(x / m, l) - 1) / (l * s)
}

/** The measurement at a given z: M·(1 + L·S·z)^(1/L). */
export function valueAtZ(z: number, { l, m, s }: LMS): number {
  if (Math.abs(l) < 1e-12) return m * Math.exp(s * z)
  return m * Math.pow(1 + l * s * z, 1 / l)
}

/**
 * z-score; for weight, WHO restricts the LMS extrapolation beyond ±3 SD and uses the distance between
 * the 2 and 3 SD curves instead.
 */
export function zScore(x: number, lms: LMS, measure: Measure): number {
  const z = rawZ(x, lms)
  if (measure !== 'weight' || Math.abs(z) <= 3) return z
  if (z > 3) {
    const sd3 = valueAtZ(3, lms), sd2 = valueAtZ(2, lms)
    return 3 + (x - sd3) / (sd3 - sd2)
  }
  const sd3 = valueAtZ(-3, lms), sd2 = valueAtZ(-2, lms)
  return -3 + (x - sd3) / (sd2 - sd3)
}

/** Standard normal CDF (Abramowitz–Stegun 7.1.26 erf, error < 1.5e-7). */
export function phi(z: number): number {
  const x = Math.abs(z) / Math.SQRT2
  const t = 1 / (1 + 0.3275911 * x)
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y)
}

/** Percentile (0–100) for a value in table units (kg / cm), or null outside the table's ages. */
export function percentile(x: number, measure: Measure, sex: BabySex, days: number, tables: Record<Measure, LmsTable>): number | null {
  const lms = tables[measure]?.[sex]?.[days]
  if (!(x > 0) || !lms || days < 0) return null
  return 100 * phi(zScore(x, lms, measure))
}

/** Value of a measurement in table units; weight converts from grams. */
export function measureValue(p: GrowthPayload, m: Measure): number | null {
  if (m === 'weight') return p.weightG != null ? p.weightG / 1000 : null
  if (m === 'length') return p.lengthCm
  return p.headCm
}

export type PercentileDisplay = { kind: 'below' | 'above' | 'value'; value: number }

/** Avoids false precision at the extremes. */
export function displayPercentile(p: number): PercentileDisplay {
  if (p < 0.1) return { kind: 'below', value: 0.1 }
  if (p > 99.9) return { kind: 'above', value: 99.9 }
  return { kind: 'value', value: p }
}

let cache: Promise<Record<Measure, LmsTable>> | null = null

/** Loads the bundled CSV tables once (cached by the service worker for offline use). */
export function loadTables(base = '/who'): Promise<Record<Measure, LmsTable>> {
  cache ??= Promise.all(
    MEASURES.map((m) => fetch(`${base}/who-${m}-for-age.csv`).then((r) => r.text()).then(parseLmsCsv)),
  ).then(([weight, length, head]) => ({ weight, length, head }))
  return cache
}
