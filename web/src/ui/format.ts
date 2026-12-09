import { locale, t } from '../i18n'
import { readBottle, readBreastfeed, readDiaper, readGrowth, readMedication, readPump, readSleep, readSolids, readTemperature, sideMs } from '../domain/payloads'
import { startOfDay } from '../domain/rules'
import { eventEnd, ms, type BabyEvent, type EventType } from '../domain/types'

export const ICONS: Record<EventType, string> = {
  sleep: '🌙', breastfeed: '🤱', bottle: '🍼', solids: '🥣', pump: '🫗', diaper: '🧷',
  growth: '📏', medication: '💊', temperature: '🌡️', note: '📝',
}

export const TYPE_NAMES: Record<EventType, string> = {
  sleep: 'Sleep', breastfeed: 'Breastfeed', bottle: 'Bottle', solids: 'Solids', pump: 'Pump', diaper: 'Diaper',
  growth: 'Growth', medication: 'Medication', temperature: 'Temperature', note: 'Note',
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
}
export const optionName = (v: string) => t(OPTION_NAMES[v] ?? v)

export const MEMBER_COLORS = ['#5856d6', '#ff2d55', '#34c759', '#ff9500', '#00a5c8', '#af52de']

export const fmtNum = (n: number, digits = 0) =>
  n.toLocaleString(locale, { maximumFractionDigits: digits, minimumFractionDigits: 0 })

export const fmtTime = (t: number) => new Date(t).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })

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

export function fmtAgo(at: number, now = Date.now()): string {
  if (now - at < 60_000) return t('just now')
  return t('{d} ago', { d: fmtDuration(now - at) })
}

export function summary(e: BabyEvent, now = Date.now()): string {
  const dur = () => (e.isRunning ? t('running · {d}', { d: fmtDuration(now - ms(e.startedAt)) }) : fmtDuration(eventEnd(e, now) - ms(e.startedAt)))
  switch (e.type) {
    case 'sleep': return `${dur()} · ${optionName(readSleep(e.payload).location)}`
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
      return `${fmtNum(p.celsius, 1)} °C · ${optionName(p.method)}`
    }
    case 'note': return e.note ?? ''
  }
}

/** `datetime-local` input value for a timestamp, in local time. */
export function toInput(at: number): string {
  const d = new Date(at)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
export const fromInput = (v: string) => (v ? new Date(v).getTime() : NaN)

/** Parses "3,5" and "3.5". */
export const parseNum = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(',', '.')))
