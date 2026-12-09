import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ageDays, CHART_PERCENTILES, displayPercentile, parseLmsCsv, percentile, valueAtZ, type Measure } from '../src/domain/growth'
import type { BabySex } from '../src/domain/types'

const load = (m: Measure) => parseLmsCsv(readFileSync(new URL(`../public/who/who-${m}-for-age.csv`, import.meta.url), 'utf8'))
const tables = { weight: load('weight'), length: load('length'), head: load('head') }

// P3, P15, P50, P85, P97 read off WHO's expanded percentile tables (daily ages).
const rows: [Measure, BabySex, number, number[]][] = [
  ['weight', 'male', 14, [2.849, 3.232, 3.753, 4.334, 4.854]],
  ['weight', 'male', 61, [4.39, 4.892, 5.571, 6.324, 6.996]],
  ['weight', 'male', 120, [5.611, 6.191, 6.97, 7.83, 8.596]],
  ['weight', 'male', 274, [7.24, 7.948, 8.902, 9.959, 10.903]],
  ['weight', 'male', 548, [8.871, 9.747, 10.939, 12.274, 13.478]],
  ['weight', 'female', 14, [2.702, 3.068, 3.569, 4.131, 4.637]],
  ['weight', 'female', 61, [4.007, 4.481, 5.132, 5.866, 6.534]],
  ['weight', 'female', 120, [5.063, 5.622, 6.394, 7.271, 8.075]],
  ['weight', 'female', 274, [6.565, 7.258, 8.226, 9.346, 10.389]],
  ['weight', 'female', 548, [8.173, 9.026, 10.232, 11.65, 12.993]],
  ['head', 'male', 14, [33.667, 34.654, 35.865, 37.076, 38.063]],
  ['head', 'male', 61, [36.929, 37.919, 39.135, 40.351, 41.341]],
  ['head', 'male', 120, [39.328, 40.336, 41.573, 42.81, 43.818]],
  ['head', 'male', 274, [42.638, 43.699, 45.001, 46.303, 47.364]],
  ['head', 'male', 548, [44.877, 45.997, 47.372, 48.747, 49.867]],
  ['head', 'female', 14, [33.073, 34.04, 35.227, 36.414, 37.381]],
  ['head', 'female', 61, [35.978, 37.002, 38.258, 39.514, 40.538]],
  ['head', 'female', 120, [38.148, 39.216, 40.526, 41.837, 42.905]],
  ['head', 'female', 274, [41.314, 42.444, 43.831, 45.218, 46.348]],
  ['head', 'female', 548, [43.645, 44.811, 46.243, 47.675, 48.841]],
]

describe('PercentileCalculator', () => {
  it.each(rows)('%s %s day %i matches WHO within 0.5', (m, sex, day, values) => {
    values.forEach((v, i) => {
      expect(Math.abs(percentile(v, m, sex, day, tables)! - [3, 15, 50, 85, 97][i])).toBeLessThan(0.5)
    })
  })

  it('returns 50 for the median', () => {
    for (const m of ['weight', 'length', 'head'] as Measure[])
      for (const s of ['male', 'female'] as BabySex[])
        for (const d of [0, 30, 365, 1000]) expect(percentile(tables[m][s][d].m, m, s, d, tables)).toBeCloseTo(50, 6)
  })

  it('covers 0 to 1826 days and returns null outside', () => {
    expect(tables.weight.male).toHaveLength(1827)
    expect(percentile(4, 'weight', 'male', -1, tables)).toBeNull()
    expect(percentile(20, 'weight', 'male', 1827, tables)).toBeNull()
  })

  it('curve values invert the z-score', () => {
    const lms = tables.length.female[100]
    for (const [p, z] of CHART_PERCENTILES) expect(percentile(valueAtZ(z, lms), 'length', 'female', 100, tables)).toBeCloseTo(p, 2)
  })

  it('shows extremes as bounds', () => {
    expect(displayPercentile(0.05).kind).toBe('below')
    expect(displayPercentile(99.95).kind).toBe('above')
    expect(displayPercentile(52.3)).toEqual({ kind: 'value', value: 52.3 })
  })

  it('counts whole local days since birth', () => {
    expect(ageDays('2026-10-02', Date.parse('2026-10-03T06:00:00Z'))).toBe(1)
  })
})
