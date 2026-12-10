// Type-specific details stored as JSON in `BabyEvent.payload`.
//
// Readers are lenient: missing keys and unknown enum values fall back to defaults, so a payload written
// by an older or newer version of the app always decodes. Bump PAYLOAD_VERSION when a shape changes
// and keep new fields optional.

import type { BabyEvent } from './types'

export const SLEEP_LOCATIONS = ['crib', 'bed', 'stroller', 'car', 'carrier', 'arms', 'other'] as const
export const BOTTLE_CONTENTS = ['breastMilk', 'formula', 'mixed'] as const
export const SOLIDS_REACTIONS = ['none', 'liked', 'refused', 'rash', 'vomited'] as const
export const DIAPER_KINDS = ['wet', 'dirty', 'mixed', 'dry'] as const
export const GROWTH_SOURCES = ['home', 'doctor'] as const
export const MEDICATION_UNITS = ['ml', 'mg', 'drops', 'piece'] as const
export const TEMPERATURE_METHODS = ['rectal', 'ear', 'forehead', 'armpit'] as const
export const SIDES = ['left', 'right'] as const
/** German check-ups (U-Untersuchungen) as printed in the Gelbes Heft. */
export const EXAMS = ['U1', 'U2', 'U3', 'U4', 'U5', 'U6', 'U7', 'U7a', 'U8', 'U9'] as const
/** Vaccines in the STIKO schedule for the first two years; `mmrv` is the combined MMR + varicella shot. */
export const VACCINES = ['sixfold', 'pneumococcal', 'rotavirus', 'menB', 'menC', 'mmr', 'varicella', 'mmrv', 'other'] as const

export type SleepLocation = (typeof SLEEP_LOCATIONS)[number]
export type BottleContent = (typeof BOTTLE_CONTENTS)[number]
export type SolidsReaction = (typeof SOLIDS_REACTIONS)[number]
export type DiaperKind = (typeof DIAPER_KINDS)[number]
export type GrowthSource = (typeof GROWTH_SOURCES)[number]
export type MedicationUnit = (typeof MEDICATION_UNITS)[number]
export type TemperatureMethod = (typeof TEMPERATURE_METHODS)[number]
export type Side = (typeof SIDES)[number]
export type Exam = (typeof EXAMS)[number]
export type Vaccine = (typeof VACCINES)[number]

export const otherSide = (s: Side): Side => (s === 'left' ? 'right' : 'left')
export const isWet = (k: DiaperKind) => k === 'wet' || k === 'mixed'
export const isDirty = (k: DiaperKind) => k === 'dirty' || k === 'mixed'

export interface SleepPayload { location: SleepLocation }
export interface Segment { side: Side; start: string; end: string | null }
export interface BreastfeedPayload { segments: Segment[] }
export interface BottlePayload { content: BottleContent }
export interface SolidsPayload { foods: string[]; firstTime: boolean; reaction: SolidsReaction }
export interface PumpPayload { leftML: number; rightML: number }
export interface DiaperPayload { kind: DiaperKind; colorNote: string | null }
export interface GrowthPayload { weightG: number | null; lengthCm: number | null; headCm: number | null; source: GrowthSource }
export interface MedicationPayload { name: string; dose: number; unit: MedicationUnit }
export interface TemperaturePayload { celsius: number; method: TemperatureMethod }
export interface CheckupPayload { exam: Exam }
/** `dose` is the dose number in the series (1, 2, 3); `product` and `batch` are copied from the vaccination record. */
export interface VaccinationPayload { vaccine: Vaccine; dose: number | null; product: string; batch: string }

type Raw = Record<string, unknown> | null | undefined

function oneOf<T extends string>(raw: Raw, key: string, allowed: readonly T[], fallback: T): T {
  const v = raw?.[key]
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback
}
function num(raw: Raw, key: string, fallback: number): number {
  const v = raw?.[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}
function optNum(raw: Raw, key: string): number | null {
  const v = raw?.[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}
function str(raw: Raw, key: string, fallback: string): string {
  const v = raw?.[key]
  return typeof v === 'string' ? v : fallback
}

export const readSleep = (r: Raw): SleepPayload => ({ location: oneOf(r, 'location', SLEEP_LOCATIONS, 'crib') })

export function readBreastfeed(r: Raw): BreastfeedPayload {
  const segs = Array.isArray(r?.segments) ? (r!.segments as unknown[]) : []
  return {
    segments: segs.flatMap((s) => {
      const o = s as Raw
      const start = str(o, 'start', '')
      if (!start) return []
      const end = o?.end
      return [{ side: oneOf(o, 'side', SIDES, 'left'), start, end: typeof end === 'string' ? end : null }]
    }),
  }
}

export const readBottle = (r: Raw): BottlePayload => ({ content: oneOf(r, 'content', BOTTLE_CONTENTS, 'formula') })

export const readSolids = (r: Raw): SolidsPayload => ({
  foods: Array.isArray(r?.foods) ? (r!.foods as unknown[]).filter((f): f is string => typeof f === 'string') : [],
  firstTime: r?.firstTime === true,
  reaction: oneOf(r, 'reaction', SOLIDS_REACTIONS, 'none'),
})

export const readPump = (r: Raw): PumpPayload => ({ leftML: num(r, 'leftML', 0), rightML: num(r, 'rightML', 0) })

export const readDiaper = (r: Raw): DiaperPayload => {
  const c = r?.colorNote
  return { kind: oneOf(r, 'kind', DIAPER_KINDS, 'wet'), colorNote: typeof c === 'string' && c ? c : null }
}

export const readGrowth = (r: Raw): GrowthPayload => ({
  weightG: optNum(r, 'weightG'),
  lengthCm: optNum(r, 'lengthCm'),
  headCm: optNum(r, 'headCm'),
  source: oneOf(r, 'source', GROWTH_SOURCES, 'home'),
})

export const readMedication = (r: Raw): MedicationPayload => ({
  name: str(r, 'name', ''),
  dose: num(r, 'dose', 0),
  unit: oneOf(r, 'unit', MEDICATION_UNITS, 'ml'),
})

export const readTemperature = (r: Raw): TemperaturePayload => ({
  celsius: num(r, 'celsius', 0),
  method: oneOf(r, 'method', TEMPERATURE_METHODS, 'rectal'),
})

export const readCheckup = (r: Raw): CheckupPayload => ({ exam: oneOf(r, 'exam', EXAMS, 'U1') })

export const readVaccination = (r: Raw): VaccinationPayload => {
  const dose = optNum(r, 'dose')
  return {
    vaccine: oneOf(r, 'vaccine', VACCINES, 'other'),
    dose: dose != null && dose >= 1 ? Math.round(dose) : null,
    product: str(r, 'product', ''),
    batch: str(r, 'batch', ''),
  }
}

/** Milliseconds spent on one side; an open segment counts until `now`. */
export function sideMs(p: BreastfeedPayload, side: Side, now = Date.now()): number {
  return p.segments
    .filter((s) => s.side === side)
    .reduce((sum, s) => sum + Math.max(0, (s.end ? Date.parse(s.end) : now) - Date.parse(s.start)), 0)
}

export const lastSide = (p: BreastfeedPayload): Side | null => p.segments.at(-1)?.side ?? null

/** Sequential segments for a manually entered feed. */
export function manualBreastfeed(startMs: number, leftMin: number, rightMin: number, firstSide: Side = 'left'): BreastfeedPayload {
  const order: [Side, number][] = firstSide === 'left' ? [['left', leftMin], ['right', rightMin]] : [['right', rightMin], ['left', leftMin]]
  let cursor = startMs
  const segments: Segment[] = []
  for (const [side, min] of order) {
    if (min <= 0) continue
    const end = cursor + min * 60_000
    segments.push({ side, start: new Date(cursor).toISOString(), end: new Date(end).toISOString() })
    cursor = end
  }
  return { segments }
}

export const GROWTH_RANGES = { weightG: [1000, 25000], lengthCm: [40, 120], headCm: [30, 55] } as const

export function implausibleGrowth(p: GrowthPayload): string[] {
  const out: string[] = []
  if (p.weightG != null && (p.weightG < 1000 || p.weightG > 25000)) out.push('weight')
  if (p.lengthCm != null && (p.lengthCm < 40 || p.lengthCm > 120)) out.push('length')
  if (p.headCm != null && (p.headCm < 30 || p.headCm > 55)) out.push('head')
  return out
}

export const breastfeedOf = (e: BabyEvent) => readBreastfeed(e.payload)
export const diaperKindOf = (e: BabyEvent) => readDiaper(e.payload).kind
