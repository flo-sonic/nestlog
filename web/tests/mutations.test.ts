import { describe, expect, it } from 'vitest'
import { logEvent, mergeDuplicates, restore, restoreVersion, softDelete, startBreastfeed, startTimer, stopTimer, switchSide, updateEvent } from '../src/domain/mutations'
import { readBreastfeed, sideMs } from '../src/domain/payloads'
import type { BabyEvent } from '../src/domain/types'
import { BABY, ctx, OWNER, PARTNER } from './helpers'

const t0 = Date.parse('2026-12-08T20:00:00Z')
const min = 60e3

describe('mutations', () => {
  it('stamps the author on create and edit', () => {
    const [e] = logEvent({ type: 'bottle', startedAt: t0, amountMl: 90, payload: { content: 'formula' } }, ctx()).events
    expect(e.createdBy).toBe(OWNER)
    expect(e.babyId).toBe(BABY)
    const m = updateEvent(e, { ...e, amountMl: 120 }, ctx(PARTNER))!
    expect(m.events[0].amountMl).toBe(120)
    expect(m.events[0].createdBy).toBe(OWNER)
    expect(m.events[0].updatedBy).toBe(PARTNER)
    expect(m.revisions[0]).toMatchObject({ action: 'edited', by: PARTNER })
    expect(m.revisions[0].snapshot?.amountMl).toBe(90)
  })

  it('writes a revision for every change and nothing for a no-op', () => {
    let { events: [e], revisions } = logEvent({ type: 'diaper', startedAt: t0, payload: { kind: 'wet' } }, ctx())
    const actions = [revisions[0].action]
    expect(updateEvent(e, { ...e }, ctx())).toBeNull()
    for (const step of [
      (x: BabyEvent) => updateEvent(x, { ...x, payload: { kind: 'dirty' } }, ctx()),
      (x: BabyEvent) => softDelete(x, ctx()),
      (x: BabyEvent) => restore(x, ctx()),
    ]) {
      const m = step(e)!
      e = m.events[0]
      actions.push(m.revisions[0].action)
    }
    expect(actions).toEqual(['created', 'edited', 'deleted', 'restored'])
    expect(e.deletedAt).toBeNull()
    expect(softDelete({ ...e, deletedAt: 'x' }, ctx())).toBeNull()
  })

  it('refuses a second timer of the same type unless replacing', () => {
    const first = startTimer({ type: 'sleep', startedAt: t0, payload: { location: 'crib' } }, [], ctx()).events[0]
    expect(() => startTimer({ type: 'sleep', startedAt: t0 + 10 * min, payload: {} }, [first], ctx())).toThrow(/already running/)
    const m = startTimer({ type: 'sleep', startedAt: t0 + 10 * min, payload: {} }, [first], ctx(), true)
    const stopped = m.events.find((e) => e.id === first.id)!
    expect(stopped.isRunning).toBe(false)
    expect(stopped.endedAt).toBe(new Date(t0 + 10 * min).toISOString())
    expect(m.events.filter((e) => e.isRunning)).toHaveLength(1)
    expect(m.revisions.map((r) => r.action)).toEqual(['timerStopped', 'created'])
  })

  it('lets either parent stop a timer; a second stop is a no-op', () => {
    const e = startTimer({ type: 'sleep', startedAt: t0, payload: {} }, [], ctx()).events[0]
    const m = stopTimer(e, t0 + 35 * min, ctx(PARTNER))!
    expect(m.events[0]).toMatchObject({ isRunning: false, createdBy: OWNER, updatedBy: PARTNER })
    expect(m.revisions[0]).toMatchObject({ action: 'timerStopped', by: PARTNER })
    expect(stopTimer(m.events[0], t0 + 36 * min, ctx())).toBeNull()
  })

  it('switching sides gives exact per-side minutes', () => {
    let e = startBreastfeed('left', t0, [], ctx()).events[0]
    e = switchSide(e, t0 + 12 * min, ctx()).events[0]
    e = stopTimer(e, t0 + 20 * min, ctx())!.events[0]
    const p = readBreastfeed(e.payload)
    expect(p.segments.map((s) => s.side)).toEqual(['left', 'right'])
    expect(sideMs(p, 'left')).toBe(12 * min)
    expect(sideMs(p, 'right')).toBe(8 * min)
    expect(p.segments.every((s) => s.end)).toBe(true)
  })

  it('restoring a version is itself an edit', () => {
    const e = logEvent({ type: 'bottle', startedAt: t0, amountMl: 90, payload: {} }, ctx()).events[0]
    const edit = updateEvent(e, { ...e, amountMl: 120 }, ctx())!
    const back = restoreVersion(edit.events[0], edit.revisions[0], ctx())!
    expect(back.events[0].amountMl).toBe(90)
    expect(back.revisions[0]).toMatchObject({ action: 'edited' })
    expect(back.revisions[0].snapshot?.amountMl).toBe(120)
  })

  it('merge soft-deletes the later-created event, the same on both phones', () => {
    const a = logEvent({ type: 'diaper', startedAt: t0, payload: { kind: 'wet' } }, ctx(OWNER, t0)).events[0]
    const b = logEvent({ type: 'diaper', startedAt: t0 + 30e3, payload: { kind: 'wet' } }, ctx(PARTNER, t0 + 30e3)).events[0]
    const m1 = mergeDuplicates(a, b, ctx())!, m2 = mergeDuplicates(b, a, ctx(PARTNER))!
    expect(m1.events[0].id).toBe(b.id)
    expect(m2.events[0].id).toBe(b.id)
    expect(m1.revisions[0].reason).toBe(`mergedDuplicateOf:${a.id}`)
  })
})
