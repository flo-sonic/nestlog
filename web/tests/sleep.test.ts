import { describe, expect, it } from 'vitest'
import { ageWakeWindow, observedWakeWindows, predictNextSleep, sleepSplit, wakeWindow } from '../src/domain/sleep'
import { weeklyReport, highlights, lastCompleteDay } from '../src/domain/insights'
import { addDays } from '../src/domain/rules'
import { ev, local } from './helpers'

const H = 3_600_000, M = 60_000

describe('wake windows', () => {
  it('grows with age', () => {
    expect(ageWakeWindow(10)).toEqual({ min: 35 * M, max: 60 * M })
    expect(ageWakeWindow(100)).toEqual({ min: 90 * M, max: 120 * M })
    expect(ageWakeWindow(1000).min).toBe(330 * M)
  })

  it('uses the age range alone without logged naps', () => {
    expect(wakeWindow(100, [], local('2026-12-08 12:00'))).toMatchObject({ ms: 105 * M, samples: 0 })
  })

  it('moves towards the logged pattern, more with more samples', () => {
    const naps = (n: number) => Array.from({ length: n }, (_, i) => {
      const day = addDays(local('2026-12-07 00:00'), -Math.floor(i / 2))
      const base = day + (i % 2 ? 13 : 9) * H
      return [ev('sleep', base, { end: base + H }), ev('sleep', base + H + 2 * H, { end: base + 4 * H })]
    }).flat()
    // Logged windows are 2 h (120 min); the age middle is 105 min.
    expect(observedWakeWindows(naps(2), 0)).toEqual([2 * H, 2 * H])
    const few = wakeWindow(100, naps(2), local('2026-12-08 12:00'))
    const many = wakeWindow(100, naps(10), local('2026-12-08 12:00'))
    expect(few.ms).toBeGreaterThan(105 * M)
    expect(few.ms).toBeLessThan(many.ms)
    expect(many.ms).toBe(120 * M)
  })

  it('ignores night wakings and gaps over 8 hours', () => {
    const e = [ev('sleep', local('2026-12-07 20:00'), { end: local('2026-12-08 02:00') }), ev('sleep', local('2026-12-08 02:30'), { end: local('2026-12-08 07:30') })]
    expect(observedWakeWindows(e, 0)).toEqual([])
  })
})

describe('predictNextSleep', () => {
  it('adds the wake window to the last wake-up and is recalculated after each nap', () => {
    const nap1 = ev('sleep', local('2026-12-08 09:00'), { end: local('2026-12-08 10:00') })
    const a = predictNextSleep(100, [nap1], local('2026-12-08 10:30'))!
    expect(a.at).toBe(local('2026-12-08 11:45'))
    expect([a.from, a.to]).toEqual([a.at - 15 * M, a.at + 15 * M])
    const nap2 = ev('sleep', local('2026-12-08 11:50'), { end: local('2026-12-08 12:40') })
    expect(predictNextSleep(100, [nap1, nap2], local('2026-12-08 13:00'))!.awakeSince).toBe(local('2026-12-08 12:40'))
  })

  it('is null while asleep, without sleeps, or after a gap of over a day', () => {
    expect(predictNextSleep(100, [ev('sleep', local('2026-12-08 09:00'), { isRunning: true })], local('2026-12-08 10:00'))).toBeNull()
    expect(predictNextSleep(100, [], local('2026-12-08 10:00'))).toBeNull()
    expect(predictNextSleep(100, [ev('sleep', local('2026-12-06 09:00'), { end: local('2026-12-06 10:00') })], local('2026-12-08 10:00'))).toBeNull()
  })

  it('flags evening predictions as bedtime', () => {
    expect(predictNextSleep(100, [ev('sleep', local('2026-12-08 16:30'), { end: local('2026-12-08 17:00') })], local('2026-12-08 17:10'))!.bedtime).toBe(true)
  })
})

describe('sleepSplit', () => {
  it('splits sleep into the night starting that evening and the day', () => {
    const e = [
      ev('sleep', local('2026-12-07 19:30'), { end: local('2026-12-08 06:30') }),
      ev('sleep', local('2026-12-08 09:00'), { end: local('2026-12-08 10:00') }),
      ev('sleep', local('2026-12-08 18:30'), { end: local('2026-12-09 06:00') }),
    ]
    const s = sleepSplit(local('2026-12-08 12:00'), e)
    expect(s.dayMs).toBe(1.5 * H)
    expect(s.nightMs).toBe(11 * H)
    expect(s.naps).toBe(2)
    expect(s.longestNightMs).toBe(11.5 * H)
    expect(s.logged).toBe(true)
  })
})

describe('weeklyReport', () => {
  const NOW = local('2026-12-15 12:00')

  it('compares the last 7 complete days with the 7 before', () => {
    expect(lastCompleteDay(NOW)).toBe(local('2026-12-14 00:00'))
    expect(lastCompleteDay(local('2026-12-15 05:00'))).toBe(local('2026-12-13 00:00'))
    const events = []
    for (let i = 0; i < 14; i++) {
      const day = addDays(local('2026-12-01 00:00'), i)
      const thisWeek = i >= 7
      const night = (thisWeek ? 10 : 10 + 40 / 60) * H
      events.push(ev('sleep', day + 19.5 * H, { end: day + 19.5 * H + night }))
      events.push(ev('bottle', day + 8 * H, { amountMl: 120, payload: { content: 'formula' } }))
    }
    const r = weeklyReport(events, NOW)
    expect(r.thisWeek).toEqual([local('2026-12-08 00:00'), local('2026-12-14 00:00')])
    const night = r.metrics.find((m) => m.key === 'nightSleep')!
    expect(night.delta).toBeCloseTo(-40 * M)
    expect(night.notable).toBe(true)
    expect(r.metrics.find((m) => m.key === 'bottleMl')!.notable).toBe(false)
    expect(highlights(r).map((m) => m.key)).toEqual(['nightSleep', 'longestStretch'])
  })

  it('needs at least 3 days of data per week', () => {
    const e = [ev('sleep', local('2026-12-12 20:00'), { end: local('2026-12-13 06:00') })]
    const night = weeklyReport(e, NOW).metrics.find((m) => m.key === 'nightSleep')!
    expect([night.thisWeek, night.lastWeek, night.notable]).toEqual([null, null, false])
  })
})

describe('buildReport', () => {
  it('covers the 14 complete days before today and averages only logged days', async () => {
    const { buildReport } = await import('../src/domain/report')
    const baby = { id: 'b', name: 'Mila', birthDate: '2026-09-02', sex: 'female' as const, createdAt: '' }
    const e = [
      ev('bottle', local('2026-12-14 08:00'), { amountMl: 120 }),
      ev('bottle', local('2026-12-13 08:00'), { amountMl: 100 }),
      ev('medication', local('2026-12-10 09:00'), { payload: { name: 'Vitamin D', dose: 1, unit: 'drops' } }),
      ev('medication', local('2026-11-20 09:00'), { payload: { name: 'Old', dose: 1, unit: 'drops' } }),
      ev('growth', local('2026-10-01 10:00'), { payload: { weightG: 4000, lengthCm: null, headCm: null, source: 'doctor' } }),
      ev('bottle', local('2026-12-15 08:00'), { amountMl: 500 }),
    ]
    const r = buildReport(baby, e, local('2026-12-15 12:00'))
    expect([r.from, r.to]).toEqual([local('2026-12-01 00:00'), local('2026-12-14 00:00')])
    expect(r.days).toHaveLength(14)
    expect(r.days.filter((d) => d.logged)).toHaveLength(3)
    expect(r.average!.bottleMl).toBeCloseTo(220 / 3)
    expect(r.medication.map((m) => [m.payload.name, m.count])).toEqual([['Vitamin D', 1]])
    expect(r.growth).toHaveLength(1)
    expect(r.growth[0].values.weight).toEqual({ value: 4, percentile: null })
    expect(r.growth[0].values.length).toBeNull()
  })
})
