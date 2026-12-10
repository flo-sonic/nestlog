// Dosing intervals and daily maximums for the medications in the shared settings. All pure.
//
// The app never suggests a dose. It only applies the interval and the maximum the parents entered from the
// leaflet or the paediatrician, and warns before a dose that would break them.

import { readMedication } from './payloads'
import { normalize } from './rules'
import type { MedicationDef } from './settings'
import { ms, type BabyEvent } from './types'

const H = 3_600_000
const DAY = 24 * H

export const isDoseOf = (def: Pick<MedicationDef, 'name'>, e: BabyEvent) =>
  !e.deletedAt && e.type === 'medication' && normalize(readMedication(e.payload).name) === normalize(def.name)

/** Doses of this medication, newest first. */
export function dosesOf(def: Pick<MedicationDef, 'name'>, events: BabyEvent[]): BabyEvent[] {
  return events.filter((e) => isDoseOf(def, e)).sort((a, b) => ms(b.startedAt) - ms(a.startedAt))
}

export interface MedStatus {
  last: BabyEvent | null
  /** Doses in the 24 hours before `now`. */
  count24h: number
  /** Earliest time the next dose fits both the interval and the daily maximum; null without any dose. */
  nextAt: number | null
}

export function medStatus(def: MedicationDef, events: BabyEvent[], now = Date.now()): MedStatus {
  const doses = dosesOf(def, events).filter((e) => ms(e.startedAt) <= now)
  const last = doses[0] ?? null
  const recent = doses.filter((e) => now - ms(e.startedAt) < DAY)
  if (!last) return { last, count24h: 0, nextAt: null }
  let nextAt = ms(last.startedAt) + def.intervalH * H
  if (def.maxPer24h != null && recent.length >= def.maxPer24h) {
    // The oldest dose that has to drop out of the 24-hour window before another one fits.
    const oldest = recent[def.maxPer24h - 1]
    nextAt = Math.max(nextAt, ms(oldest.startedAt) + DAY)
  }
  return { last, count24h: recent.length, nextAt }
}

export interface DoseCheck {
  /** The previous dose was less than the interval before `at`. */
  tooSoon: BabyEvent | null
  /** Doses in the 24 hours around `at` including this one, when that is more than allowed. */
  overMax: number | null
}

/** Checks a dose about to be logged at `at` (it may be in the past). `ignoreId` skips the entry being edited. */
export function checkDose(def: MedicationDef, events: BabyEvent[], at: number, ignoreId?: string): DoseCheck {
  const doses = dosesOf(def, events).filter((e) => e.id !== ignoreId)
  const tooSoon = doses.find((e) => Math.abs(at - ms(e.startedAt)) < def.intervalH * H) ?? null
  let overMax: number | null = null
  if (def.maxPer24h != null) {
    // Any 24-hour window containing `at`: count doses in [start, start + 24 h) for each start at a dose time.
    const times = [...doses.map((e) => ms(e.startedAt)), at].filter((x) => Math.abs(x - at) < DAY).sort((a, b) => a - b)
    for (const start of times) {
      if (start > at) break
      const n = times.filter((x) => x >= start && x < start + DAY).length
      if (n > def.maxPer24h) overMax = Math.max(overMax ?? 0, n)
    }
  }
  return { tooSoon, overMax }
}

export const findMedication = (defs: MedicationDef[], name: string) => defs.find((d) => normalize(d.name) === normalize(name))
