import type { BabyEvent } from '../src/domain/types'
import { newEvent, type Ctx } from '../src/domain/mutations'
import type { EventType } from '../src/domain/types'

export const OWNER = '11111111-1111-1111-1111-111111111111'
export const PARTNER = '22222222-2222-2222-2222-222222222222'
export const BABY = '33333333-3333-3333-3333-333333333333'

let counter = 0
export const ctx = (me = OWNER, now = Date.parse('2026-12-08T20:00:00Z')): Ctx => ({
  babyId: BABY, me, now, timeZoneId: 'Europe/Berlin',
  newId: () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
})

/** Local Berlin time (tests run with TZ=Europe/Berlin). */
export const local = (s: string) => new Date(s.replace(' ', 'T')).getTime()

export function ev(type: EventType, start: number, opts: Omit<Partial<BabyEvent>, 'payload'> & { payload?: object; end?: number } = {}): BabyEvent {
  const { end, payload, ...rest } = opts
  return { ...newEvent({ type, startedAt: start, endedAt: end ?? null, payload: payload ?? {} }, ctx()), ...rest }
}
