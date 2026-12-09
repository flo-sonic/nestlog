import { describe, expect, it } from 'vitest'
import { daySummary, findDuplicates, isForgotten, todayStatus, changes } from '../src/domain/rules'
import { manualBreastfeed, readGrowth, readSleep, readSolids, readBreastfeed, sideMs } from '../src/domain/payloads'
import { ev, local, PARTNER } from './helpers'

describe('DaySummary', () => {
  it('runs in Europe/Berlin', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('Europe/Berlin')
  })

  it('splits sleep across midnight by day', () => {
    const e = [ev('sleep', local('2026-12-07 21:00'), { end: local('2026-12-08 06:30') })]
    expect(daySummary(local('2026-12-07 12:00'), e).sleepMs).toBe(3 * 3600e3)
    expect(daySummary(local('2026-12-08 12:00'), e).sleepMs).toBe(6.5 * 3600e3)
  })

  it('counts elapsed time on the spring DST day (28 March 2027)', () => {
    const e = [ev('sleep', local('2027-03-28 01:30'), { end: local('2027-03-28 03:30') })]
    expect(daySummary(local('2027-03-28 12:00'), e).sleepMs).toBe(3600e3)
    const whole = [ev('sleep', local('2027-03-27 22:00'), { end: local('2027-03-29 02:00') })]
    expect(daySummary(local('2027-03-28 12:00'), whole).sleepMs).toBe(23 * 3600e3)
  })

  it('counts elapsed time on the autumn DST day (31 October 2027)', () => {
    const start = local('2027-10-31 01:30')
    expect(daySummary(start, [ev('sleep', start, { end: start + 3 * 3600e3 })]).sleepMs).toBe(3 * 3600e3)
    const whole = [ev('sleep', local('2027-10-30 22:00'), { end: local('2027-11-01 02:00') })]
    expect(daySummary(start, whole).sleepMs).toBe(25 * 3600e3)
  })

  it('places an event logged in another time zone on the local day', () => {
    const e = ev('bottle', Date.parse('2026-12-07T23:30:00-05:00'), { amountMl: 120 })
    expect(daySummary(local('2026-12-07 12:00'), [e]).bottleMl).toBe(0)
    expect(daySummary(local('2026-12-08 12:00'), [e]).bottleMl).toBe(120)
  })

  it('totals feeds, bottle ml and diapers, ignoring deleted events', () => {
    const day = local('2026-12-08 12:00')
    const events = [
      ev('bottle', local('2026-12-08 08:00'), { amountMl: 120 }),
      ev('bottle', local('2026-12-08 11:00'), { amountMl: 90 }),
      ev('bottle', local('2026-12-08 09:00'), { amountMl: 500, deletedAt: '2026-12-08T09:01:00Z' }),
      ev('breastfeed', local('2026-12-08 14:00'), { end: local('2026-12-08 14:15'), payload: manualBreastfeed(local('2026-12-08 14:00'), 10, 5) }),
      ev('diaper', local('2026-12-08 08:10'), { payload: { kind: 'wet' } }),
      ev('diaper', local('2026-12-08 11:10'), { payload: { kind: 'mixed' } }),
      ev('diaper', local('2026-12-08 15:10'), { payload: { kind: 'dirty' } }),
      ev('diaper', local('2026-12-08 18:10'), { payload: { kind: 'dry' } }),
    ]
    const s = daySummary(day, events)
    expect(s.feedCount).toBe(3)
    expect(s.bottleMl).toBe(210)
    expect(s.diaperCount).toBe(4)
    expect(s.wetDiapers).toBe(2)
    expect(s.dirtyDiapers).toBe(2)
    expect(s.breastfeedMs).toBe(15 * 60e3)
  })

  it('counts a running sleep until now', () => {
    const e = ev('sleep', local('2026-12-08 13:00'), { isRunning: true })
    expect(daySummary(local('2026-12-08 12:00'), [e], local('2026-12-08 13:35')).sleepMs).toBe(35 * 60e3)
  })
})

describe('Today header and timers', () => {
  it('derives the four cards', () => {
    const running = ev('sleep', local('2026-12-08 13:00'), { isRunning: true })
    const s = todayStatus([
      ev('breastfeed', local('2026-12-08 12:00'), { end: local('2026-12-08 12:15'), payload: manualBreastfeed(local('2026-12-08 12:00'), 10, 5) }),
      ev('diaper', local('2026-12-08 12:20'), { payload: { kind: 'dirty' } }),
      running,
    ])
    expect(s.lastFeed?.type).toBe('breastfeed')
    expect(s.runningSleep?.id).toBe(running.id)
    expect(s.lastDiaper?.payload.kind).toBe('dirty')
    expect(s.nextSide).toBe('left')
  })

  it('flags forgotten timers', () => {
    const now = local('2026-12-08 12:00')
    expect(isForgotten(ev('breastfeed', now - 75 * 60e3, { isRunning: true }), now)).toBe(true)
    expect(isForgotten(ev('sleep', now - 13 * 3600e3, { isRunning: true }), now)).toBe(false)
  })
})

describe('DuplicateDetector', () => {
  const t0 = Date.parse('2026-12-08T14:02:00Z')
  const at = (s: number) => t0 + s * 1000

  it.each(['bottle', 'breastfeed', 'solids'] as const)('%s within 10 minutes (edge inclusive)', (type) => {
    expect(findDuplicates(ev(type, at(0)), [ev(type, at(600))])).toHaveLength(1)
    expect(findDuplicates(ev(type, at(0)), [ev(type, at(601))])).toHaveLength(0)
  })

  it('never matches different types', () => {
    expect(findDuplicates(ev('bottle', at(0)), [ev('breastfeed', at(0))])).toHaveLength(0)
  })

  it('diaper: same kind within 5 minutes', () => {
    const wet = ev('diaper', at(0), { payload: { kind: 'wet' } })
    expect(findDuplicates(wet, [ev('diaper', at(300), { payload: { kind: 'wet' } })])).toHaveLength(1)
    expect(findDuplicates(wet, [ev('diaper', at(301), { payload: { kind: 'wet' } })])).toHaveLength(0)
    expect(findDuplicates(wet, [ev('diaper', at(0), { payload: { kind: 'dirty' } })])).toHaveLength(0)
  })

  it('sleep: overlapping ranges only', () => {
    const a = ev('sleep', at(0), { end: at(3600) })
    expect(findDuplicates(a, [ev('sleep', at(3599), { end: at(7200) })])).toHaveLength(1)
    expect(findDuplicates(a, [ev('sleep', at(3600), { end: at(7200) })])).toHaveLength(0)
    expect(findDuplicates(ev('sleep', at(1800), { isRunning: true }), [a], at(86400))).toHaveLength(1)
  })

  it('temperature within 5 minutes', () => {
    const a = ev('temperature', at(0), { payload: { celsius: 38 } })
    expect(findDuplicates(a, [ev('temperature', at(300))])).toHaveLength(1)
    expect(findDuplicates(a, [ev('temperature', at(301))])).toHaveLength(0)
  })

  it('growth on the same local day', () => {
    const a = ev('growth', Date.parse('2026-12-08T07:00:00Z'))
    expect(findDuplicates(a, [ev('growth', Date.parse('2026-12-08T21:00:00Z'))])).toHaveLength(1)
    expect(findDuplicates(a, [ev('growth', Date.parse('2026-12-08T23:30:00Z'))])).toHaveLength(0)
  })

  it('medication: same name within 4 hours is strong', () => {
    const given = ev('medication', at(0), { createdBy: PARTNER, payload: { name: 'Paracetamol', dose: 2.5, unit: 'ml' } })
    const m = findDuplicates(ev('medication', at(3600), { payload: { name: ' paracetamol ' } }), [given])
    expect(m).toHaveLength(1)
    expect(m[0].severity).toBe('strong')
    expect(m[0].existing.createdBy).toBe(PARTNER)
    expect(findDuplicates(ev('medication', at(0), { payload: { name: 'Ibuprofen' } }), [given])).toHaveLength(0)
    expect(findDuplicates(ev('medication', at(4 * 3600 + 1), { payload: { name: 'Paracetamol' } }), [given])).toHaveLength(0)
  })

  it('ignores deleted events and the candidate itself; closest first', () => {
    const a = ev('bottle', at(0))
    expect(findDuplicates(a, [a, ev('bottle', at(60), { deletedAt: '2026-12-08T14:04:00Z' })])).toHaveLength(0)
    const far = ev('bottle', at(500)), near = ev('bottle', at(-100))
    expect(findDuplicates(a, [far, near]).map((m) => m.existing.id)).toEqual([near.id, far.id])
  })
})

describe('Payloads', () => {
  it('decodes old or partial payloads with defaults', () => {
    expect(readGrowth({ weightG: 4100 })).toEqual({ weightG: 4100, lengthCm: null, headCm: null, source: 'home' })
    expect(readSleep({ location: 'hammock', futureField: 1 }).location).toBe('crib')
    expect(readSolids({})).toEqual({ foods: [], firstTime: false, reaction: 'none' })
    expect(readBreastfeed(undefined).segments).toEqual([])
  })

  it('computes per-side minutes for a manual feed', () => {
    const p = manualBreastfeed(local('2026-12-08 03:00'), 12, 8)
    expect(sideMs(p, 'left')).toBe(12 * 60e3)
    expect(sideMs(p, 'right')).toBe(8 * 60e3)
  })

  it('lists changed fields', () => {
    const a = ev('bottle', local('2026-12-08 14:02'), { amountMl: 90, payload: { content: 'formula' } })
    const b = { ...a, amountMl: 120, payload: { content: 'breastMilk' } }
    expect(changes(a, b).map((c) => c.field)).toEqual(['amountMl', 'payload.content'])
  })
})
