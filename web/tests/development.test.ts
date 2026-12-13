import { describe, expect, it } from 'vitest'
import { ERUPTION_ORDER, milestones, nextMilestone, nextTooth, teeth } from '../src/domain/development'
import { readMilestone, readSleep, readSymptom, readTooth, TEETH } from '../src/domain/payloads'
import { buildReport } from '../src/domain/report'
import { findDuplicates } from '../src/domain/rules'
import type { Baby } from '../src/domain/types'
import { BABY, ev, local } from './helpers'

const baby: Baby = { id: BABY, name: 'Ida', birthDate: '2026-04-01', sex: 'female', createdAt: '2026-04-01T10:00:00Z' }

describe('payload readers', () => {
  it('fall back to defaults for missing or unknown values', () => {
    expect(readSymptom({ symptoms: ['cough', 'nonsense', 'cough', 3], severity: 'extreme' })).toEqual({ symptoms: ['cough'], severity: 'mild' })
    expect(readMilestone({})).toEqual({ milestone: 'other', title: '' })
    expect(readTooth({ tooth: '99' })).toEqual({ tooth: '71' })
    expect(readSleep({ location: 'car' })).toEqual({ location: 'car', pauses: [] })
    expect(readSleep({ pauses: [{ start: 'not a date' }, { start: '2026-12-08T02:00:00Z', end: 5 }] }).pauses)
      .toEqual([{ start: '2026-12-08T02:00:00Z', end: null }])
  })

  it('lists every primary tooth once, in both the chart and the eruption order', () => {
    expect(new Set(TEETH).size).toBe(20)
    expect([...ERUPTION_ORDER].sort()).toEqual([...TEETH].sort())
  })
})

describe('milestones and teeth', () => {
  const smile1 = ev('milestone', local('2026-05-20 10:00'), { payload: { milestone: 'smiles', title: '' } })
  const smile2 = ev('milestone', local('2026-05-25 10:00'), { payload: { milestone: 'smiles', title: '' } })
  const own = ev('milestone', local('2026-07-01 10:00'), { payload: { milestone: 'other', title: 'First swim' } })
  const tooth = ev('tooth', local('2026-11-02 08:00'), { payload: { tooth: '71' } })
  const gone = ev('tooth', local('2026-11-01 08:00'), { payload: { tooth: '81' }, deletedAt: '2026-11-01T09:00:00Z' })

  it('keeps the first entry of each milestone and lists named ones separately', () => {
    const m = milestones([smile2, own, smile1])
    expect(m.reached.get('smiles')?.id).toBe(smile1.id)
    expect(m.other.map((e) => e.id)).toEqual([own.id])
    expect(nextMilestone([smile1])).toBe('laughs')
  })

  it('ignores deleted teeth and suggests the one that usually comes next', () => {
    expect([...teeth([tooth, gone]).keys()]).toEqual(['71'])
    expect(nextTooth([tooth, gone])).toBe('81')
    expect(nextTooth([])).toBe('71')
  })

  it('warns about logging the same tooth or milestone twice, but not two named ones', () => {
    const again = ev('tooth', local('2026-12-01 08:00'), { payload: { tooth: '71' } })
    expect(findDuplicates(again, [tooth])).toHaveLength(1)
    expect(findDuplicates(ev('tooth', local('2026-12-01 08:00'), { payload: { tooth: '81' } }), [tooth])).toHaveLength(0)
    expect(findDuplicates(smile2, [smile1])).toHaveLength(1)
    const own2 = ev('milestone', local('2026-08-01 10:00'), { payload: { milestone: 'other', title: 'Zoo' } })
    expect(findDuplicates(own2, [own])).toHaveLength(0)
  })

  it('goes into the report: symptoms for the period, milestones and teeth from the start', () => {
    const cough = ev('symptom', local('2026-12-05 09:00'), { payload: { symptoms: ['cough'], severity: 'moderate' }, note: 'at night' })
    const old = ev('symptom', local('2026-10-01 09:00'), { payload: { symptoms: ['rash'], severity: 'mild' } })
    const r = buildReport(baby, [cough, old, smile1, smile2, own, tooth, gone], local('2026-12-08 12:00'))
    expect(r.symptoms).toEqual([{ at: local('2026-12-05 09:00'), payload: { symptoms: ['cough'], severity: 'moderate' }, note: 'at night' }])
    expect(r.milestones.map((m) => m.payload.milestone)).toEqual(['smiles', 'other'])
    expect(r.teeth).toEqual({ count: 1, first: local('2026-11-02 08:00') })
  })
})
