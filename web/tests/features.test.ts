import { describe, expect, it } from 'vitest'
import { dailyTotals, feverData, sleepBlocks } from '../src/domain/charts'
import { allergenChecklist, foodsTried, matchesAllergen } from '../src/domain/foods'
import { checkDose, medStatus } from '../src/domain/medication'
import { buildReport } from '../src/domain/report'
import { notificationSchedule } from '../src/domain/schedule'
import { bottleChoices, DEFAULT_QUICK, inQuietHours, readBabySettings, readMemberPrefs, type MedicationDef } from '../src/domain/settings'
import { ev, local } from './helpers'

const baby = { id: 'b', name: 'Mila', birthDate: '2026-09-02', sex: 'female' as const, createdAt: '' }
const para: MedicationDef = { id: 'p', name: 'Paracetamol', dose: 2.5, unit: 'ml', intervalH: 6, maxPer24h: 3, remind: true }
const dose = (at: number, name = 'Paracetamol') => ev('medication', at, { payload: { name, dose: 2.5, unit: 'ml' } })

describe('settings', () => {
  it('falls back to defaults and drops invalid medications', () => {
    const s = readBabySettings({ medications: [{ name: 'Ibuprofen', intervalH: 8 }, { name: '', intervalH: 4 }, { name: 'X', intervalH: -1 }], feedReminderH: 0 })
    expect(s.medications.map((m) => m.name)).toEqual(['Ibuprofen'])
    expect(s.medications[0]).toMatchObject({ unit: 'ml', maxPer24h: null, remind: false })
    expect(s.feedReminderH).toBeNull()
    expect(s.bottlePresets).toEqual([60, 90, 120, 150, 180])
    expect(readBabySettings({ bottlePresets: [150, 90, 90, -5, 2000] }).bottlePresets).toEqual([90, 150])
  })

  it('reads member prefs leniently', () => {
    const p = readMemberPrefs({ quickButtons: ['bottle', 'nope', 'bottle', 'diaper'], notify: { feed: false }, quietFrom: '22:00', quietTo: '25:00' })
    expect(p.quickButtons).toEqual(['bottle', 'diaper'])
    expect(p.notify).toMatchObject({ feed: false, timer: true, partner: true })
    expect(p.quietTo).toBeNull()
    expect(readMemberPrefs(undefined).quickButtons).toEqual(DEFAULT_QUICK)
  })

  it('knows quiet hours across midnight in the member time zone', () => {
    const p = { quietFrom: '22:00', quietTo: '06:30', timeZone: 'Europe/Berlin' }
    expect(inQuietHours(p, local('2026-12-08 23:15'))).toBe(true)
    expect(inQuietHours(p, local('2026-12-09 06:29'))).toBe(true)
    expect(inQuietHours(p, local('2026-12-09 06:30'))).toBe(false)
    expect(inQuietHours({ ...p, timeZone: 'America/New_York' }, local('2026-12-08 23:15'))).toBe(false) // 17:15 there
    expect(inQuietHours({ quietFrom: null, quietTo: null, timeZone: null }, 0)).toBe(false)
  })

  it('offers the presets plus the last bottle amount', () => {
    expect(bottleChoices(readBabySettings({ bottlePresets: [120, 150] }), [ev('bottle', 0, { amountMl: 135 })])).toEqual([120, 135, 150])
  })
})

describe('medication', () => {
  it('computes the next dose from the interval', () => {
    const s = medStatus(para, [dose(local('2026-12-08 08:00')), dose(local('2026-12-08 01:00'), 'Ibuprofen')], local('2026-12-08 10:00'))
    expect(s.count24h).toBe(1)
    expect(s.nextAt).toBe(local('2026-12-08 14:00'))
  })

  it('waits for the daily maximum', () => {
    const events = [dose(local('2026-12-08 02:00')), dose(local('2026-12-08 08:00')), dose(local('2026-12-08 14:00'))]
    const s = medStatus(para, events, local('2026-12-08 19:00'))
    expect(s.count24h).toBe(3)
    expect(s.nextAt).toBe(local('2026-12-09 02:00')) // the 02:00 dose has to leave the 24-hour window
  })

  it('warns about a dose too soon or over the maximum', () => {
    const events = [dose(local('2026-12-08 02:00')), dose(local('2026-12-08 08:00')), dose(local('2026-12-08 14:00'))]
    expect(checkDose(para, events, local('2026-12-08 16:00')).tooSoon?.startedAt).toBe(events[2].startedAt)
    expect(checkDose(para, events, local('2026-12-08 21:00'))).toMatchObject({ tooSoon: null, overMax: 4 })
    expect(checkDose(para, events, local('2026-12-09 02:30'))).toMatchObject({ tooSoon: null, overMax: null })
    // Editing a dose doesn't compare it with itself.
    expect(checkDose(para, events, local('2026-12-08 14:30'), events[2].id).tooSoon).toBeNull()
  })
})

describe('foods', () => {
  const solids = (at: number, foods: string[], reaction = 'none') => ev('solids', at, { payload: { foods, firstTime: false, reaction } })

  it('lists each food once with count and reactions', () => {
    const f = foodsTried([
      solids(local('2026-12-01 12:00'), ['Karotte', 'Rührei']),
      solids(local('2026-12-03 12:00'), ['karotte'], 'rash'),
    ])
    expect(f.map((x) => [x.name, x.count])).toEqual([['Karotte', 2], ['Rührei', 1]])
    expect(f[0].reactions).toEqual([{ reaction: 'rash', at: local('2026-12-03 12:00') }])
  })

  it('matches allergens in English and German without false hits', () => {
    expect(matchesAllergen('erdnussmus', ['erdnuss'])).toBe(true)
    expect(matchesAllergen('brei', ['ei', 'eier'])).toBe(false)
    expect(matchesAllergen('ei mit spinat', ['ei'])).toBe(true)
    expect(matchesAllergen('peanut butter', ['butter'])).toBe(false)
    const list = allergenChecklist(foodsTried([solids(local('2026-12-01 12:00'), ['Erdnussbutter', 'Weizengrieß'], 'vomited')]))
    const by = Object.fromEntries(list.map((a) => [a.key, a]))
    expect(by.peanut.count).toBe(1)
    expect(by.peanut.concerning).toBe(true)
    expect(by.wheat.first).toBe(local('2026-12-01 12:00'))
    expect(by.milk.count).toBe(0)
  })
})

describe('charts', () => {
  it('splits sleep across midnight into blocks per day', () => {
    const e = [ev('sleep', local('2026-12-08 20:00'), { end: local('2026-12-09 06:00') })]
    expect(sleepBlocks(e, local('2026-12-08 00:00'))).toEqual([{ from: 20 / 24, to: 1, running: false }])
    expect(sleepBlocks(e, local('2026-12-09 00:00'))).toEqual([{ from: 0, to: 6 / 24, running: false }])
  })

  it('totals each day', () => {
    const e = [ev('bottle', local('2026-12-08 08:00'), { amountMl: 120 }), ev('diaper', local('2026-12-09 08:00'), { payload: { kind: 'mixed' } })]
    const d = dailyTotals(e, local('2026-12-08 00:00'), 3, local('2026-12-11 00:00'))
    expect(d.map((x) => [x.bottleMl, x.wet, x.dirty, x.logged])).toEqual([[120, 0, 0, true], [0, 1, 1, true], [0, 0, 0, false]])
  })

  it('collects temperatures and doses for the fever chart', () => {
    const e = [ev('temperature', local('2026-12-08 08:00'), { payload: { celsius: 38.6, method: 'rectal' } }), dose(local('2026-12-08 08:10'))]
    const f = feverData(e, local('2026-12-08 00:00'), local('2026-12-09 00:00'))
    expect(f.max).toBe(38.6)
    expect(f.doses).toHaveLength(1)
  })
})

describe('notification schedule', () => {
  const now = local('2026-12-08 10:00')

  it('reminds about forgotten timers, feeds and the next dose', () => {
    const settings = readBabySettings({ feedReminderH: 3, medications: [para] })
    const events = [
      ev('sleep', local('2026-12-08 09:30'), { isRunning: true }),
      ev('bottle', local('2026-12-08 08:00'), { amountMl: 120 }),
      dose(local('2026-12-08 07:00')),
    ]
    const s = notificationSchedule(baby, settings, events, now).filter((x) => x.kind !== 'checkup')
    expect(s.map((x) => [x.kind, x.fireAt])).toEqual([
      ['feed', local('2026-12-08 11:00')],
      ['medication', local('2026-12-08 13:00')],
      ['timer', local('2026-12-08 23:30')],
    ])
    expect(s[0].body.de).toContain('Stunden')
    expect(s[0].body.en).toBe('The last feed was 3 hours ago.')
  })

  it('leaves out feed reminders when off and timers that are done', () => {
    const events = [ev('breastfeed', local('2026-12-08 08:00'), { end: local('2026-12-08 08:20') })]
    expect(notificationSchedule(baby, readBabySettings({}), events, now).filter((x) => x.kind !== 'checkup')).toEqual([])
  })

  it('reminds about check-ups ahead of time, with stable keys', () => {
    // Born 2 Sep: the U4 window opens 2 Nov, U5 on 2 Feb. Within 45 days of 8 Dec: U5 "book" on 19 Jan.
    const s = notificationSchedule(baby, readBabySettings({}), [], now).filter((x) => x.kind === 'checkup')
    expect(s.map((x) => x.key)).toContain('exam:U5:book')
    expect(s.find((x) => x.key === 'exam:U5:book')!.fireAt).toBe(local('2027-01-19 09:00'))
  })
})

describe('report period', () => {
  it('covers a chosen number of days up to a chosen day, with temperatures and vaccinations', () => {
    const e = [
      ev('temperature', local('2026-12-03 08:00'), { payload: { celsius: 38.4, method: 'ear' } }),
      ev('vaccination', local('2026-11-20 09:00'), { payload: { vaccine: 'sixfold', dose: 1 } }),
      ev('vaccination', local('2026-11-01 09:00'), { payload: { vaccine: 'menB', dose: 1 } }),
    ]
    const r = buildReport(baby, e, local('2026-12-15 12:00'), null, 30, local('2026-12-05 00:00'))
    expect([r.from, r.to]).toEqual([local('2026-11-06 00:00'), local('2026-12-05 00:00')])
    expect(r.days).toHaveLength(30)
    expect(r.temperatures).toEqual([{ at: local('2026-12-03 08:00'), celsius: 38.4, method: 'ear', fever: true }])
    expect(r.vaccinations.map((v) => v.payload.vaccine)).toEqual(['sixfold'])
  })
})
