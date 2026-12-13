import { describe, expect, it } from 'vitest'
import { pauseSleep, resumeSleep, stopTimer } from '../src/domain/mutations'
import { asleepMs, clipPauses, openPause, readSleep, sleepIntervals } from '../src/domain/payloads'
import { daySummary, todayStatus } from '../src/domain/rules'
import { sleepSplit } from '../src/domain/sleep'
import { sleepBlocks } from '../src/domain/charts'
import { iso } from '../src/domain/types'
import { atOrAfter } from '../src/ui/format'
import { ctx, ev, local } from './helpers'

const H = 3_600_000, M = 60_000

const running = (start: number, pauses: { start: number; end: number | null }[] = []) =>
  ev('sleep', start, { isRunning: true, payload: { location: 'crib', pauses: pauses.map((p) => ({ start: iso(p.start), end: p.end == null ? null : iso(p.end) })) } })

describe('pausing a sleep', () => {
  const t0 = local('2026-12-07 19:00')

  it('opens a waking and closes it again', () => {
    const e = running(t0)
    const paused = pauseSleep(e, local('2026-12-08 02:00'), ctx())!.events[0]
    expect(paused.isRunning).toBe(true)
    expect(openPause(paused)?.start).toBe(iso(local('2026-12-08 02:00')))
    expect(pauseSleep(paused, local('2026-12-08 02:05'), ctx())).toBeNull()

    const resumed = resumeSleep(paused, local('2026-12-08 02:20'), ctx())!
    expect(resumed.revisions[0].action).toBe('edited')
    const after = resumed.events[0]
    expect(openPause(after)).toBeNull()
    expect(readSleep(after.payload).pauses).toEqual([{ start: iso(local('2026-12-08 02:00')), end: iso(local('2026-12-08 02:20')) }])
    expect(resumeSleep(after, local('2026-12-08 03:00'), ctx())).toBeNull()
  })

  it('drops a waking shorter than a minute (a mistap)', () => {
    const paused = pauseSleep(running(t0), local('2026-12-08 02:00'), ctx())!.events[0]
    const after = resumeSleep(paused, local('2026-12-08 02:00') + 20_000, ctx())!.events[0]
    expect(readSleep(after.payload).pauses).toEqual([])
  })

  it('only works on a running sleep', () => {
    expect(() => pauseSleep(ev('sleep', t0, { end: t0 + H }), t0, ctx())).toThrow()
    expect(() => pauseSleep(ev('breastfeed', t0, { isRunning: true }), t0, ctx())).toThrow()
  })

  it('ends the sleep when the waking began if stopped while awake', () => {
    const e = running(t0, [{ start: local('2026-12-08 05:30'), end: null }])
    const stopped = stopTimer(e, local('2026-12-08 07:00'), ctx())!.events[0]
    expect(stopped.isRunning).toBe(false)
    expect(stopped.endedAt).toBe(iso(local('2026-12-08 05:30')))
    expect(readSleep(stopped.payload).pauses).toEqual([])
  })

  it('keeps earlier wakings when stopped', () => {
    const e = running(t0, [{ start: local('2026-12-08 02:00'), end: local('2026-12-08 02:20') }])
    const stopped = stopTimer(e, local('2026-12-08 06:00'), ctx())!.events[0]
    expect(stopped.endedAt).toBe(iso(local('2026-12-08 06:00')))
    expect(readSleep(stopped.payload).pauses).toHaveLength(1)
  })
})

describe('time asleep', () => {
  const t0 = local('2026-12-07 19:00')
  const night = ev('sleep', t0, {
    end: local('2026-12-08 07:00'),
    payload: { location: 'crib', pauses: [{ start: iso(local('2026-12-07 23:00')), end: iso(local('2026-12-07 23:30')) }, { start: iso(local('2026-12-08 03:00')), end: iso(local('2026-12-08 04:00')) }] },
  })

  it('leaves out the wakings', () => {
    expect(sleepIntervals(night)).toEqual([
      [t0, local('2026-12-07 23:00')],
      [local('2026-12-07 23:30'), local('2026-12-08 03:00')],
      [local('2026-12-08 04:00'), local('2026-12-08 07:00')],
    ])
    expect(asleepMs(night)).toBe(12 * H - 90 * M)
  })

  it('stops counting during an open waking', () => {
    const e = running(t0, [{ start: local('2026-12-07 22:00'), end: null }])
    expect(asleepMs(e, local('2026-12-07 23:00'))).toBe(3 * H)
  })

  it('splits day totals and the night stretch by the wakings', () => {
    expect(daySummary(local('2026-12-07 12:00'), [night], local('2026-12-09 12:00')).sleepMs).toBe(5 * H - 30 * M)
    expect(daySummary(local('2026-12-08 12:00'), [night], local('2026-12-09 12:00')).sleepMs).toBe(6 * H)
    const split = sleepSplit(local('2026-12-07 12:00'), [night], local('2026-12-09 12:00'))
    expect(split.nightMs).toBe(12 * H - 90 * M)
    expect(split.longestNightMs).toBe(4 * H) // 19:00–23:00, not the whole 12 hours
  })

  it('draws a gap for each waking', () => {
    expect(sleepBlocks([night], local('2026-12-08 12:00'), local('2026-12-09 12:00'))).toHaveLength(2)
  })

  it('shows the current stretch and the waking on Today', () => {
    const asleep = running(t0, [{ start: local('2026-12-07 23:00'), end: local('2026-12-07 23:30') }])
    expect(todayStatus([asleep])).toMatchObject({ asleepSince: local('2026-12-07 23:30'), awakeSince: null })
    const awake = running(t0, [{ start: local('2026-12-07 23:00'), end: null }])
    expect(todayStatus([awake])).toMatchObject({ asleepSince: null, awakeSince: local('2026-12-07 23:00') })
  })
})

describe('clipPauses', () => {
  const p = (a: string, b: string | null) => ({ start: iso(local(a)), end: b ? iso(local(b)) : null })

  it('cuts wakings to the sleep and drops empty ones', () => {
    const list = [p('2026-12-07 18:00', '2026-12-07 19:30'), p('2026-12-08 02:00', '2026-12-08 02:30'), p('2026-12-08 06:30', null)]
    expect(clipPauses(list, local('2026-12-07 19:00'), local('2026-12-08 06:00'))).toEqual([
      p('2026-12-07 19:00', '2026-12-07 19:30'), p('2026-12-08 02:00', '2026-12-08 02:30'),
    ])
    expect(clipPauses(list, local('2026-12-07 19:00'), null)).toHaveLength(3)
  })
})

describe('waking times in the form', () => {
  it('places a time of day inside a sleep that crosses midnight', () => {
    const start = local('2026-12-07 19:30')
    expect(atOrAfter(start, '23:10')).toBe(local('2026-12-07 23:10'))
    expect(atOrAfter(start, '02:10')).toBe(local('2026-12-08 02:10'))
    expect(atOrAfter(start, '19:30')).toBe(start)
    expect(atOrAfter(local('2026-12-08 02:10'), '02:25')).toBe(local('2026-12-08 02:25'))
    expect(atOrAfter(start, '')).toBeNaN()
  })

  it('handles the night the clocks go back', () => {
    // 25 October 2026: 03:00 summer time becomes 02:00 winter time in Berlin.
    expect(atOrAfter(local('2026-10-24 20:00'), '05:00')).toBe(Date.parse('2026-10-25T04:00:00Z'))
  })
})
