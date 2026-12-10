import { describe, expect, it } from 'vitest'
import { atAge, doseSchedule, dosesGiven, examSchedule, reminders } from '../src/domain/checkups'
import { ev, local } from './helpers'

const BIRTH = '2026-09-02'

describe('check-ups', () => {
  it('computes windows from the birth date', () => {
    expect(atAge(BIRTH, { days: 2 })).toBe(local('2026-09-04 00:00'))
    expect(atAge(BIRTH, { months: 2 })).toBe(local('2026-11-02 00:00'))
    expect(atAge('2026-01-31', { months: 1 })).toBe(local('2026-02-28 00:00'))
    const s = examSchedule(BIRTH, [], local('2026-12-09 12:00'))
    const u4 = s.find((x) => x.exam === 'U4')!
    expect([u4.from, u4.to]).toEqual([local('2026-11-02 00:00'), local('2027-01-02 00:00')])
    expect(s.map((x) => x.state)).toEqual(['missed', 'missed', 'missed', 'open', 'upcoming', 'upcoming', 'upcoming', 'upcoming', 'upcoming', 'upcoming'])
  })

  it('marks recorded check-ups as done and windows opening within two weeks as soon', () => {
    const rec = ev('checkup', local('2026-12-01 10:00'), { payload: { exam: 'U4' } })
    const s = examSchedule(BIRTH, [rec], local('2027-01-20 12:00'))
    expect(s.find((x) => x.exam === 'U4')).toMatchObject({ state: 'done', record: rec })
    expect(s.find((x) => x.exam === 'U5')!.state).toBe('soon')
  })
})

describe('vaccinations', () => {
  it('counts doses by number or by records, and MMRV for both MMR and varicella', () => {
    const e = [
      ev('vaccination', local('2026-11-05 10:00'), { payload: { vaccine: 'sixfold', dose: 1 } }),
      ev('vaccination', local('2027-01-05 10:00'), { payload: { vaccine: 'sixfold' } }),
      ev('vaccination', local('2027-08-05 10:00'), { payload: { vaccine: 'mmrv', dose: 1 } }),
    ]
    expect(dosesGiven('sixfold', e)).toBe(2)
    expect(dosesGiven('mmr', e)).toBe(1)
    expect(dosesGiven('varicella', e)).toBe(1)
    expect(dosesGiven('menC', e)).toBe(0)
  })

  it('marks doses due two weeks ahead', () => {
    const s = doseSchedule(BIRTH, [], local('2026-10-25 12:00'))
    expect(s.filter((d) => d.state === 'due').map((d) => `${d.vaccine}${d.dose}`)).toEqual(['rotavirus1', 'rotavirus2', 'sixfold1', 'pneumococcal1', 'menB1'])
  })
})

describe('reminders', () => {
  it('lists open check-ups and required doses due soon, grouped by date', () => {
    const r = reminders(BIRTH, [], local('2026-12-25 12:00'))
    expect(r.map((x) => x.key)).toEqual([`exam:U4`, `dose:${local('2027-01-02 00:00')}`])
    const dose = r[1]
    expect(dose.kind === 'dose' && dose.doses.map((d) => d.vaccine)).toEqual(['sixfold', 'pneumococcal', 'menB'])
  })

  it('does not nag about doses more than 30 days overdue', () => {
    expect(reminders(BIRTH, [], local('2027-02-20 12:00')).filter((r) => r.kind === 'dose')).toEqual([])
  })
})
