import { describe, expect, it } from 'vitest'
import { parseEntry, type ParseResult } from '../src/domain/parse'
import { local } from './helpers'

const NOW = local('2026-12-08 21:00')
const p = (text: string, now = NOW) => parseEntry(text, now)
const logged = (r: ParseResult | null) => {
  if (r?.action !== 'log') throw new Error(`expected a log result, got ${JSON.stringify(r)}`)
  return r.input
}

describe('parseEntry', () => {
  it('reads "bottle 120 at 8" as the most recent 8 o\'clock', () => {
    const i = logged(p('bottle 120 at 8'))
    expect(i).toMatchObject({ type: 'bottle', amountMl: 120, payload: { content: 'formula' } })
    expect(i.startedAt).toBe(local('2026-12-08 20:00'))
    expect(logged(p('bottle 120 at 8', local('2026-12-08 09:00'))).startedAt).toBe(local('2026-12-08 08:00'))
    expect(logged(p('bottle 120 at 8', local('2026-12-08 07:00'))).startedAt).toBe(local('2026-12-07 20:00'))
  })

  it('understands German, units and minutes ago', () => {
    const i = logged(p('Flasche 90ml Muttermilch vor 10 Min'))
    expect(i).toMatchObject({ type: 'bottle', amountMl: 90, payload: { content: 'breastMilk' } })
    expect(i.startedAt).toBe(NOW - 10 * 60_000)
    expect(logged(p('Fläschchen 150 um 19:30 Uhr')).startedAt).toBe(local('2026-12-08 19:30'))
  })

  it('uses the given default bottle content', () => {
    expect(logged(parseEntry('bottle 100', NOW, { bottleContent: 'breastMilk' })).payload).toEqual({ content: 'breastMilk' })
  })

  it('reads diapers', () => {
    expect(logged(p('wet diaper')).payload).toEqual({ kind: 'wet', colorNote: null })
    expect(logged(p('poop')).payload).toMatchObject({ kind: 'dirty' })
    expect(logged(p('Windel nass und voll')).payload).toMatchObject({ kind: 'mixed' })
    expect(logged(p('Windel trocken')).payload).toMatchObject({ kind: 'dry' })
  })

  it('logs a finished sleep from a range or a duration', () => {
    const a = logged(p('nap 13:00-14:30 in the stroller'))
    expect(a).toMatchObject({ type: 'sleep', payload: { location: 'stroller' } })
    expect([a.startedAt, a.endedAt]).toEqual([local('2026-12-08 13:00'), local('2026-12-08 14:30')])
    const b = logged(p('Mittagsschlaf von 1 bis 2.30'))
    expect([b.startedAt, b.endedAt]).toEqual([local('2026-12-08 13:00'), local('2026-12-08 14:30')])
    const c = logged(p('slept 45 min'))
    expect([c.startedAt, c.endedAt]).toEqual([NOW - 45 * 60_000, NOW])
    const d = logged(p('nap at 2pm for 1h 15'))
    expect([d.startedAt, d.endedAt]).toEqual([local('2026-12-08 14:00'), local('2026-12-08 15:15')])
  })

  it('starts and stops sleep timers', () => {
    expect(p('fell asleep at 20:40')).toEqual({ action: 'start', type: 'sleep', at: local('2026-12-08 20:40') })
    expect(p('schläft')).toEqual({ action: 'start', type: 'sleep', at: NOW })
    expect(p('woke up 5 min ago')).toEqual({ action: 'stop', type: 'sleep', at: NOW - 5 * 60_000 })
    expect(p('aufgewacht')).toEqual({ action: 'stop', type: 'sleep', at: NOW })
  })

  it('reads breastfeeds per side', () => {
    const i = logged(p('breastfeed left 10 right 5 at 8'))
    expect(i.startedAt).toBe(local('2026-12-08 20:00'))
    expect(i.endedAt).toBe(local('2026-12-08 20:15'))
    expect((i.payload as { segments: { side: string }[] }).segments.map((s) => s.side)).toEqual(['left', 'right'])
    const de = logged(p('gestillt rechts 12 min links 8 min'))
    expect((de.payload as { segments: { side: string }[] }).segments.map((s) => s.side)).toEqual(['right', 'left'])
    expect(de.startedAt).toBe(NOW - 20 * 60_000)
    expect(p('stillen links')).toEqual({ action: 'start', type: 'breastfeed', at: NOW, side: 'left' })
  })

  it('reads medication with name, dose and unit', () => {
    expect(logged(p('Vitamin D 1 drop at 9'))).toMatchObject({ type: 'medication', payload: { name: 'Vitamin D', dose: 1, unit: 'drops' } })
    expect(logged(p('paracetamol 2,5 ml'))).toMatchObject({ payload: { name: 'Paracetamol', dose: 2.5, unit: 'ml' } })
    expect(p('paracetamol')?.action).toBe('form')
  })

  it('reads temperature and growth', () => {
    expect(logged(p('temp 38.2 ear'))).toMatchObject({ type: 'temperature', payload: { celsius: 38.2, method: 'ear' } })
    expect(logged(p('Fieber 38,5'))).toMatchObject({ payload: { celsius: 38.5, method: 'rectal' } })
    expect(logged(p('weight 5.2 kg length 58 cm'))).toMatchObject({ type: 'growth', payload: { weightG: 5200, lengthCm: 58, headCm: null } })
    expect(logged(p('wiegt 5,20 kg beim Kinderarzt'))).toMatchObject({ payload: { weightG: 5200, source: 'doctor' } })
    expect(logged(p('head 39.5 cm'))).toMatchObject({ payload: { headCm: 39.5, lengthCm: null } })
  })

  it('reads solids, pumping and notes', () => {
    expect(logged(p('ate carrot and apple, first time, liked it'))).toMatchObject({
      type: 'solids', payload: { foods: ['Carrot', 'Apple'], firstTime: true, reaction: 'liked' },
    })
    expect(logged(p('pumped left 60 right 40'))).toMatchObject({ type: 'pump', amountMl: 100, payload: { leftML: 60, rightML: 40 } })
    expect(p('pumped 100 ml')?.action).toBe('form')
    expect(logged(p('Note: very fussy after the bath'))).toMatchObject({ type: 'note', note: 'very fussy after the bath' })
  })

  it('returns null for text it does not understand', () => {
    expect(p('hello there')).toBeNull()
    expect(p('')).toBeNull()
  })
})
