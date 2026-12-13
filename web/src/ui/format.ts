import { locale, t } from '../i18n'
import {
  asleepMs, openPause, readBottle, readBreastfeed, readCheckup, readDiaper, readGrowth, readMedication, readMilestone, readPump, readSleep, readSolids,
  readSymptom, readTemperature, readTooth, readVaccination, sideMs, type Tooth,
} from '../domain/payloads'
import { isFever } from '../domain/charts'
import { startOfDay } from '../domain/rules'
import { eventEnd, ms, type BabyEvent, type EventType } from '../domain/types'

export const TYPE_NAMES: Record<EventType, string> = {
  sleep: 'Sleep', breastfeed: 'Breastfeed', bottle: 'Bottle', solids: 'Solids', pump: 'Pump', diaper: 'Diaper',
  growth: 'Growth', medication: 'Medication', temperature: 'Temperature', note: 'Note', vaccination: 'Vaccination', checkup: 'Check-up',
  symptom: 'Symptoms', milestone: 'Milestone', tooth: 'Tooth',
}

export const typeName = (type: EventType) => t(TYPE_NAMES[type])

export const OPTION_NAMES: Record<string, string> = {
  crib: 'Crib', bed: 'Bed', stroller: 'Stroller', car: 'Car', carrier: 'Carrier', arms: 'Arms', other: 'Other',
  breastMilk: 'Breast milk', formula: 'Formula', mixed: 'Mixed',
  none: 'No reaction', liked: 'Liked it', refused: 'Refused', rash: 'Rash', vomited: 'Vomited',
  wet: 'Wet', dirty: 'Dirty', dry: 'Dry',
  home: 'Home scale', doctor: 'Doctor',
  ml: 'ml', mg: 'mg', drops: 'drops', piece: 'piece',
  rectal: 'Rectal', ear: 'Ear', forehead: 'Forehead', armpit: 'Armpit',
  left: 'Left', right: 'Right',
  sixfold: '6-in-1 (DTaP-IPV-Hib-HepB)', pneumococcal: 'Pneumococcal', rotavirus: 'Rotavirus', menB: 'Meningococcal B',
  menC: 'Meningococcal C', mmr: 'MMR (measles, mumps, rubella)', varicella: 'Chickenpox (varicella)', mmrv: 'MMRV (MMR + chickenpox)',
  cough: 'Cough', runnyNose: 'Runny or blocked nose', vomiting: 'Vomiting', spitUp: 'Spitting up', diarrhea: 'Diarrhoea',
  constipation: 'Constipation', stickyEyes: 'Sticky eyes', earache: 'Earache', fussy: 'Fussy, cries a lot', poorFeeding: 'Feeding poorly',
  breathing: 'Trouble breathing', lethargic: 'Unusually sleepy or floppy',
  mild: 'Mild', moderate: 'Moderate', severe: 'Severe',
  smiles: 'First smile', laughs: 'Laughs out loud', holdsHead: 'Holds head up', rollsOver: 'Rolls over', reaches: 'Reaches for toys',
  sitsAlone: 'Sits without support', crawls: 'Crawls', pullsToStand: 'Pulls up to stand', standsAlone: 'Stands alone', walks: 'First steps',
  firstWord: 'First word', waves: 'Waves bye-bye', claps: 'Claps',
}
export const optionName = (v: string) => t(OPTION_NAMES[v] ?? v)

const TOOTH_KINDS = ['Central incisor', 'Lateral incisor', 'Canine', 'First molar', 'Second molar']
const QUADRANTS: Record<string, string> = { 5: 'upper right', 6: 'upper left', 7: 'lower left', 8: 'lower right' }

/** "Central incisor · lower left" (left and right as seen from the baby). */
export const toothName = (tooth: Tooth) => `${t(TOOTH_KINDS[Number(tooth[1]) - 1])} · ${t(QUADRANTS[tooth[0]])}`

export const MEMBER_COLORS = ['#5856d6', '#ff2d55', '#34c759', '#ff9500', '#00a5c8', '#af52de']

export const fmtNum = (n: number, digits = 0) =>
  n.toLocaleString(locale, { maximumFractionDigits: digits, minimumFractionDigits: 0 })

export const fmtTime = (t: number) => new Date(t).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })

export const fmtDate = (t: number) => new Date(t).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })

export const fmtDateTime = (t: number) =>
  new Date(t).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function fmtDay(day: number, now = Date.now()): string {
  const today = startOfDay(now)
  const d = startOfDay(day)
  if (d === today) return t('Today')
  if (today - d > 0 && today - d <= 26 * 3600e3) return t('Yesterday')
  return new Date(d).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })
}

export function fmtDuration(msDur: number): string {
  const mins = Math.floor(Math.max(0, msDur) / 60_000)
  if (mins < 1) return t('<1 min')
  if (mins < 60) return t('{m} min', { m: mins })
  const h = Math.floor(mins / 60), m = mins % 60
  return m ? t('{h} h {m} min', { h, m }) : t('{h} h', { h })
}

/** Live stopwatch for running timers: 0:05:09. */
export function fmtClock(msDur: number): string {
  const s = Math.floor(Math.max(0, msDur) / 1000)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`
}

/** "3 weeks old" for the header; days for the first two weeks, weeks until two months, then months. */
export function fmtAge(birthDate: string, now = Date.now()): string {
  const [y, m, d] = birthDate.split('-').map(Number)
  const days = Math.floor((startOfDay(now) - new Date(y, m - 1, d).getTime()) / 86_400_000 + 0.5)
  if (!(days >= 0)) return ''
  if (days < 14) return days === 1 ? t('1 day old') : t('{n} days old', { n: days })
  if (days < 61) return t('{n} weeks old', { n: Math.floor(days / 7) })
  const now_ = new Date(now)
  const months = (now_.getFullYear() - y) * 12 + now_.getMonth() - (m - 1) - (now_.getDate() < d ? 1 : 0)
  if (months < 24) return t('{n} months old', { n: months })
  return t('{n} years old', { n: Math.floor(months / 12) })
}

export function fmtAgo(at: number, now = Date.now()): string {
  if (now - at < 60_000) return t('just now')
  return t('{d} ago', { d: fmtDuration(now - at) })
}

export function summary(e: BabyEvent, now = Date.now()): string {
  const dur = () => (e.isRunning ? t('running · {d}', { d: fmtDuration(now - ms(e.startedAt)) }) : fmtDuration(eventEnd(e, now) - ms(e.startedAt)))
  switch (e.type) {
    case 'sleep': {
      const p = readSleep(e.payload), asleep = fmtDuration(asleepMs(e, now))
      const head = !e.isRunning ? asleep : openPause(e) ? t('awake now · {d} asleep', { d: asleep }) : t('running · {d}', { d: asleep })
      const woke = p.pauses.length ? t('woke {n}×', { n: p.pauses.length }) : ''
      return [head, woke, optionName(p.location)].filter(Boolean).join(' · ')
    }
    case 'breastfeed': {
      const p = readBreastfeed(e.payload)
      const parts = (['left', 'right'] as const).filter((s) => p.segments.some((g) => g.side === s))
        .map((s) => `${t(s === 'left' ? 'L' : 'R')} ${fmtDuration(sideMs(p, s, now))}`)
      return e.isRunning ? `${dur()} · ${parts.join(' · ')}` : parts.join(' · ') || dur()
    }
    case 'bottle': return `${fmtNum(e.amountMl)} ml · ${optionName(readBottle(e.payload).content)}`
    case 'solids': {
      const p = readSolids(e.payload)
      return [p.foods.join(', '), p.firstTime ? t('first time') : '', p.reaction !== 'none' ? optionName(p.reaction) : ''].filter(Boolean).join(' · ')
    }
    case 'pump': {
      const p = readPump(e.payload)
      return e.isRunning ? dur() : `${fmtNum(p.leftML + p.rightML)} ml (${t('L')} ${fmtNum(p.leftML)} · ${t('R')} ${fmtNum(p.rightML)})`
    }
    case 'diaper': {
      const p = readDiaper(e.payload)
      return [optionName(p.kind), p.colorNote].filter(Boolean).join(' · ')
    }
    case 'growth': {
      const p = readGrowth(e.payload)
      return [
        p.weightG != null ? `${fmtNum(p.weightG / 1000, 3)} kg` : '',
        p.lengthCm != null ? `${fmtNum(p.lengthCm, 1)} cm` : '',
        p.headCm != null ? t('head {v} cm', { v: fmtNum(p.headCm, 1) }) : '',
      ].filter(Boolean).join(' · ')
    }
    case 'medication': {
      const p = readMedication(e.payload)
      return `${p.name} ${fmtNum(p.dose, 2)} ${optionName(p.unit)}`
    }
    case 'temperature': {
      const p = readTemperature(e.payload)
      return [`${fmtNum(p.celsius, 1)} °C`, optionName(p.method), isFever(p.celsius) ? t('fever') : ''].filter(Boolean).join(' · ')
    }
    case 'note': return e.note ?? ''
    case 'checkup': return readCheckup(e.payload).exam
    case 'symptom': {
      const p = readSymptom(e.payload)
      return [p.symptoms.map(optionName).join(', '), optionName(p.severity)].filter(Boolean).join(' · ')
    }
    case 'milestone': {
      const p = readMilestone(e.payload)
      return p.milestone === 'other' ? p.title || optionName('other') : optionName(p.milestone)
    }
    case 'tooth': return toothName(readTooth(e.payload).tooth)
    case 'vaccination': {
      const p = readVaccination(e.payload)
      return [optionName(p.vaccine), p.dose ? t('dose {n}', { n: p.dose }) : '', p.product, p.batch ? t('batch {b}', { b: p.batch }) : '']
        .filter(Boolean).join(' · ')
    }
  }
}

/** `datetime-local` input value for a timestamp, in local time. */
export function toInput(at: number): string {
  const d = new Date(at)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
export const fromInput = (v: string) => (v ? new Date(v).getTime() : NaN)

/**
 * The first moment at or after `base` with the time of day `hhmm` ("02:10"), or NaN. Used for the wakings of a
 * sleep, which is shorter than a day, so a time alone is unambiguous.
 */
export function atOrAfter(base: number, hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  if (!isFinite(base) || !(h >= 0 && h < 24 && m >= 0 && m < 60)) return NaN
  const d = new Date(base)
  const same = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime()
  return same >= base ? same : new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, h, m).getTime()
}

/** Parses "3,5" and "3.5". */
export const parseNum = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(',', '.')))
