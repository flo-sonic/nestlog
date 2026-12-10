// German check-ups (U1–U9, Kinder-Richtlinie of the G-BA) and the STIKO vaccination schedule for the
// first two years. Dates are computed from the birth date in local time. All pure.

import { readCheckup, readVaccination, type Exam, type Vaccine } from './payloads'
import type { BabyEvent } from './types'

type Age = { days?: number; months?: number }

/** Local midnight of birth date + age; month arithmetic follows the calendar (31 Jan + 1 month = 28/29 Feb). */
export function atAge(birthDate: string, age: Age): number {
  const [y, m, d] = birthDate.split('-').map(Number)
  const months = age.months ?? 0
  const lastDay = new Date(y, m - 1 + months + 1, 0).getDate()
  return new Date(y, m - 1 + months, Math.min(d, lastDay) + (age.days ?? 0)).getTime()
}

// ---------------------------------------------------------------------------------------------
// Check-ups

/** Recommended age window per check-up; `to` is exclusive ("3.–4. Lebensmonat" = from 2 to 4 months). */
export const EXAM_WINDOWS: Record<Exam, { from: Age; to: Age }> = {
  U1: { from: { days: 0 }, to: { days: 1 } },
  U2: { from: { days: 2 }, to: { days: 10 } },
  U3: { from: { days: 21 }, to: { days: 35 } },
  U4: { from: { months: 2 }, to: { months: 4 } },
  U5: { from: { months: 5 }, to: { months: 7 } },
  U6: { from: { months: 9 }, to: { months: 12 } },
  U7: { from: { months: 20 }, to: { months: 24 } },
  U7a: { from: { months: 33 }, to: { months: 36 } },
  U8: { from: { months: 45 }, to: { months: 48 } },
  U9: { from: { months: 59 }, to: { months: 64 } },
}

export type ExamState = 'done' | 'open' | 'soon' | 'upcoming' | 'missed'

export interface ExamStatus {
  exam: Exam
  from: number
  /** Exclusive end of the window. */
  to: number
  state: ExamState
  record: BabyEvent | null
}

export const SOON_MS = 14 * 86_400_000

export function examSchedule(birthDate: string, events: BabyEvent[], now = Date.now()): ExamStatus[] {
  const records = events.filter((e) => !e.deletedAt && e.type === 'checkup')
  return (Object.keys(EXAM_WINDOWS) as Exam[]).map((exam) => {
    const from = atAge(birthDate, EXAM_WINDOWS[exam].from)
    const to = atAge(birthDate, EXAM_WINDOWS[exam].to)
    const record = records.find((e) => readCheckup(e.payload).exam === exam) ?? null
    const state: ExamState = record ? 'done'
      : now >= to ? 'missed'
      : now >= from ? 'open'
      : from - now <= SOON_MS ? 'soon'
      : 'upcoming'
    return { exam, from, to, state, record }
  })
}

// ---------------------------------------------------------------------------------------------
// Vaccinations

export interface Dose {
  vaccine: Exclude<Vaccine, 'mmrv' | 'other'>
  dose: number
  age: Age
  /** Only needed with some products (e.g. the third rotavirus dose with a three-dose vaccine). */
  optional?: boolean
}

/** STIKO vaccination calendar (2+1 schedule) up to 15 months. Your paediatrician decides the actual plan. */
export const DOSES: Dose[] = [
  { vaccine: 'rotavirus', dose: 1, age: { days: 42 } },
  { vaccine: 'rotavirus', dose: 2, age: { months: 2 } },
  { vaccine: 'rotavirus', dose: 3, age: { months: 3 }, optional: true },
  { vaccine: 'sixfold', dose: 1, age: { months: 2 } },
  { vaccine: 'pneumococcal', dose: 1, age: { months: 2 } },
  { vaccine: 'menB', dose: 1, age: { months: 2 } },
  { vaccine: 'sixfold', dose: 2, age: { months: 4 } },
  { vaccine: 'pneumococcal', dose: 2, age: { months: 4 } },
  { vaccine: 'menB', dose: 2, age: { months: 4 } },
  { vaccine: 'sixfold', dose: 3, age: { months: 11 } },
  { vaccine: 'pneumococcal', dose: 3, age: { months: 11 } },
  { vaccine: 'mmr', dose: 1, age: { months: 11 } },
  { vaccine: 'varicella', dose: 1, age: { months: 11 } },
  { vaccine: 'menB', dose: 3, age: { months: 12 } },
  { vaccine: 'menC', dose: 1, age: { months: 12 } },
  { vaccine: 'mmr', dose: 2, age: { months: 15 } },
  { vaccine: 'varicella', dose: 2, age: { months: 15 } },
]

export type DoseState = 'done' | 'due' | 'upcoming'

export interface DoseStatus extends Dose {
  dueAt: number
  state: DoseState
}

/** How many doses of `vaccine` are recorded: the highest dose number given, or the number of records. */
export function dosesGiven(vaccine: Dose['vaccine'], events: BabyEvent[]): number {
  const records = events
    .filter((e) => !e.deletedAt && e.type === 'vaccination')
    .map((e) => readVaccination(e.payload))
    .filter((p) => p.vaccine === vaccine || (p.vaccine === 'mmrv' && (vaccine === 'mmr' || vaccine === 'varicella')))
  return Math.max(records.length, ...records.map((p) => p.dose ?? 0))
}

export function doseSchedule(birthDate: string, events: BabyEvent[], now = Date.now()): DoseStatus[] {
  return DOSES.map((d) => {
    const dueAt = atAge(birthDate, d.age)
    const state: DoseState = dosesGiven(d.vaccine, events) >= d.dose ? 'done' : dueAt - now <= SOON_MS ? 'due' : 'upcoming'
    return { ...d, dueAt, state }
  })
}

// ---------------------------------------------------------------------------------------------
// Reminders for the Today screen

export type Reminder =
  | { kind: 'exam'; key: string; exam: ExamStatus }
  | { kind: 'dose'; key: string; doses: DoseStatus[]; dueAt: number }

/** How far back a missed vaccination still shows as a reminder (older ones only show on the check-ups screen). */
export const DOSE_REMINDER_MS = 30 * 86_400_000

/**
 * Check-ups whose window is open or opens within two weeks, and required doses due within two weeks
 * (grouped by due date, since several are given at the same visit). Missed check-ups don't nag here.
 */
export function reminders(birthDate: string, events: BabyEvent[], now = Date.now()): Reminder[] {
  const out: Reminder[] = examSchedule(birthDate, events, now)
    .filter((x) => x.state === 'open' || x.state === 'soon')
    .map((exam) => ({ kind: 'exam', key: `exam:${exam.exam}`, exam }))
  const due = doseSchedule(birthDate, events, now).filter((d) => d.state === 'due' && !d.optional && now - d.dueAt <= DOSE_REMINDER_MS)
  const byDate = new Map<number, DoseStatus[]>()
  for (const d of due) byDate.set(d.dueAt, [...(byDate.get(d.dueAt) ?? []), d])
  for (const [dueAt, doses] of [...byDate].sort((a, b) => a[0] - b[0])) out.push({ kind: 'dose', key: `dose:${dueAt}`, doses, dueAt })
  return out
}
