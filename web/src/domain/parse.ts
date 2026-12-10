// Natural-language entries ("bottle 120 at 8", "Windel voll vor 10 min", "nap 13:00-14:30").
// A small rule-based parser for English and German that runs entirely on the phone: no text is sent
// anywhere. Dictation from the iOS keyboard's microphone produces the same text, so it covers voice too.

import { manualBreastfeed, type BottleContent, type DiaperKind, type MedicationUnit, type Side, type SleepLocation, type SolidsReaction, type TemperatureMethod } from './payloads'
import type { LogInput } from './mutations'
import type { EventType } from './types'

export type TimedType = 'sleep' | 'breastfeed' | 'pump'

export type ParseResult =
  /** A complete entry. */
  | { action: 'log'; input: LogInput }
  /** Start a timer. */
  | { action: 'start'; type: TimedType; at: number; side?: Side }
  /** Stop the running timer of this type. */
  | { action: 'stop'; type: TimedType; at: number }
  /** Recognised, but required details are missing: open the form with what we have. */
  | { action: 'form'; input: LogInput }

const MIN = 60_000

// ---------------------------------------------------------------------------------------------
// Text helpers

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/[–—]/g, '-')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[,;!?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Matches any of the words or phrases as whole words. */
const words = (...ws: string[]) => new RegExp(`(?:^|[^a-z])(?:${ws.join('|')})(?=$|[^a-z])`)
const has = (s: string, re: RegExp) => re.test(s)

// ---------------------------------------------------------------------------------------------
// Times

const CLOCK = String.raw`(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|uhr|h)?`
const HOURS = String.raw`h|hr|hrs|hour|hours|std|stunde|stunden`
const MINUTES = String.raw`m|min|mins|minute|minutes|minuten`

function atClock(day: Date, h: number, m: number) {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime()
}

/** The most recent time at h:m (or h+12:m when no am/pm is given) that isn't after `limit`. */
function resolveClock(h: number, m: number, mer: string | undefined, limit: number): number | null {
  if (h > 23 || m > 59) return null
  let hours: number[]
  if (mer === 'pm') hours = [h < 12 ? h + 12 : h]
  else if (mer === 'am') hours = [h === 12 ? 0 : h]
  else hours = h === 12 ? [12, 0] : h < 12 ? [h, h + 12] : [h]
  const today = new Date(limit), yesterday = new Date(limit - 86_400_000)
  const candidates = [today, yesterday].flatMap((d) => hours.map((hh) => atClock(d, hh, m))).filter((t) => t <= limit)
  return candidates.length ? Math.max(...candidates) : null
}

interface Times { at?: number; end?: number; duration?: number }

/** Finds and removes time expressions. `now` + 5 minutes is the latest time we accept. */
function takeTimes(s: string, now: number): { s: string; times: Times } {
  const limit = now + 5 * MIN
  const times: Times = {}
  const cut = (re: RegExp, fn: (m: RegExpMatchArray) => boolean) => {
    const m = s.match(re)
    if (m && fn(m)) s = (s.slice(0, m.index) + ' ' + s.slice(m.index! + m[0].length)).replace(/\s+/g, ' ').trim()
  }

  // Ranges: "13:00-14:30", "from 1 to 2.30 pm", "von 13 bis 14 uhr"
  cut(new RegExp(String.raw`(?:from |von )?${CLOCK}\s*(?:-|to|until|till|bis)\s*${CLOCK}`), (m) => {
    const ranged = m[0].includes(':') || /from|von|to |until|till|bis/.test(m[0]) || m[3] || m[6]
    if (!ranged) return false
    const end = resolveClock(+m[4], +(m[5] ?? 0), m[6] ?? m[3], limit)
    if (end == null) return false
    const start = resolveClock(+m[1], +(m[2] ?? 0), m[3] ?? m[6], end)
    if (start == null) return false
    times.at = start
    times.end = end
    return true
  })
  // "10 min ago", "vor 2 std", "1h ago"
  cut(new RegExp(String.raw`(?:vor (\d+(?:\.\d+)?) ?(${HOURS}|${MINUTES})|(\d+(?:\.\d+)?) ?(${HOURS}|${MINUTES}) ago)(?=$|\s)`), (m) => {
    const n = Number(m[1] ?? m[3]), unit = m[2] ?? m[4]
    times.at = now - n * (new RegExp(`^(?:${HOURS})$`).test(unit) ? 60 : 1) * MIN
    return true
  })
  cut(/(?:^|\s)(?:just now|right now|now|jetzt|gerade(?: eben)?)(?=$|\s)/, () => { times.at ??= now; return true })
  // "at 8", "um 8:30", "8:30", "8pm", "20 uhr"
  if (times.at == null) {
    cut(new RegExp(String.raw`(?:(?:^|\s)(?:at|um|@)\s*${CLOCK}|(?:^|\s)(\d{1,2})[:.](\d{2})(?!\s*(?:kg|g|cm|ml|mg|°|grad|c)\b)\s*(am|pm|uhr)?|(?:^|\s)(\d{1,2})\s*(am|pm|uhr))(?=$|\s)`), (m) => {
      const h = +(m[1] ?? m[4] ?? m[7]), min = +(m[2] ?? m[5] ?? 0), mer = m[3] ?? m[6] ?? m[8]
      const t = resolveClock(h, min, mer === 'h' ? undefined : mer, limit)
      if (t == null) return false
      times.at = t
      return true
    })
  }
  // Durations: "45 min", "1h 30", "1.5 h", "for 20 minutes"
  cut(new RegExp(String.raw`(?:(?:for|fur|lang) )?(\d+(?:\.\d+)?) ?(${HOURS})(?: ?(\d+) ?(?:${MINUTES})?)?(?=$|\s)`), (m) => {
    times.duration = (Number(m[1]) * 60 + Number(m[3] ?? 0)) * MIN
    return true
  })
  if (times.duration == null) {
    cut(new RegExp(String.raw`(?:(?:for|fur|lang) )?(\d+) ?(?:${MINUTES})(?=$|\s)`), (m) => {
      times.duration = Number(m[1]) * MIN
      return true
    })
  }
  return { s, times }
}

// ---------------------------------------------------------------------------------------------
// Vocabulary

const T = {
  note: words('note', 'notiz'),
  temperature: words('temp', 'temperature', 'temperatur', 'fever', 'fieber', 'grad', 'degrees'),
  growth: words('weight', 'weighs', 'weighed', 'gewicht', 'wiegt', 'gewogen', 'length', 'height', 'lange', 'grosse', 'head', 'kopf', 'kopfumfang'),
  pump: words('pump', 'pumped', 'pumping', 'abpumpen', 'abgepumpt', 'gepumpt', 'pumpen'),
  breastfeed: words('breastfeed', 'breastfed', 'breast', 'nursing', 'nursed', 'nurse', 'stillen', 'gestillt', 'stillt', 'brust', 'angelegt'),
  bottle: words('bottle', 'formula', 'flasche', 'flaschchen', 'pre', 'milk', 'milch', 'muttermilch'),
  solids: words('solids', 'ate', 'eaten', 'food', 'puree', 'brei', 'beikost', 'gegessen', 'isst', 'meal'),
  diaper: words('diaper', 'nappy', 'wet', 'dirty', 'poop', 'poo', 'pooped', 'pee', 'dry', 'windel', 'nass', 'voll', 'kacka', 'stuhl', 'pipi', 'trocken', 'gewickelt', 'wickeln'),
  medication: words('med', 'meds', 'medicine', 'medication', 'medikament', 'vitamin', 'vit', 'paracetamol', 'ibuprofen', 'nurofen', 'fiebersaft', 'zapfchen', 'drops?', 'tropfen', 'dose', 'dosis', 'globuli'),
  sleep: words('sleep', 'slept', 'sleeping', 'asleep', 'nap', 'napped', 'napping', 'schlaf', 'schlaft', 'schlafen', 'geschlafen', 'nickerchen', 'mittagsschlaf', 'eingeschlafen',
    'woke', 'awake', 'aufgewacht', 'wach'),
}
const STOP = words('stop', 'stopp', 'stopped', 'woke', 'woke up', 'awake', 'up', 'done', 'finished', 'ended', 'aufgewacht', 'wach', 'ende', 'beendet', 'fertig')
const START = words('start', 'started', 'starte', 'gestartet', 'beginn', 'begin', 'fell asleep', 'asleep', 'sleeping', 'eingeschlafen', 'schlaft', 'schlaft ein', 'now', 'jetzt')
const PAST = words('slept', 'napped', 'geschlafen', 'gestillt', 'nursed', 'breastfed', 'abgepumpt', 'gepumpt', 'pumped')

const ORDER: (keyof typeof T)[] = ['note', 'temperature', 'growth', 'pump', 'bottle', 'breastfeed', 'solids', 'diaper', 'medication', 'sleep']

function detectType(s: string): EventType | null {
  for (const k of ORDER) if (has(s, T[k])) return k
  if (/\d+(?:\.\d+)? ?ml\b/.test(s)) return 'bottle'
  if (/\d+(?:\.\d+)? ?(?:kg|g)\b/.test(s)) return 'growth'
  if (/\b3[4-9](?:\.\d)?\b|\b4[0-2](?:\.\d)?\b/.test(s) && /°|grad|c\b/.test(s)) return 'temperature'
  return null
}

/** The first captured group that matched, as a number. */
const number = (s: string, re: RegExp) => {
  const g = s.match(re)?.slice(1).find((x) => x != null)
  return g != null ? Number(g) : null
}
const firstNumber = (s: string) => number(s, /(\d+(?:\.\d+)?)/)

function sideMinutes(s: string): { left: number | null; right: number | null; side: Side | null } {
  // "left 10" wins over "10 left", so "rechts 12 min links 8 min" doesn't read 12 as the left side.
  const left = number(s, /(?:left|links|\bl)\s*(\d+)/) ?? number(s, /(\d+)\s*(?:min\w*\s*)?(?:left|links)/)
  const right = number(s, /(?:right|rechts|\br)\s*(\d+)/) ?? number(s, /(\d+)\s*(?:min\w*\s*)?(?:right|rechts)/)
  const side: Side | null = has(s, words('left', 'links')) ? 'left' : has(s, words('right', 'rechts')) ? 'right' : null
  return { left, right, side }
}

const pick = <K extends string>(s: string, table: [K, RegExp][], fallback: K): K => table.find(([, re]) => re.test(s))?.[0] ?? fallback

const LOCATIONS: [SleepLocation, RegExp][] = [
  ['stroller', words('stroller', 'pram', 'buggy', 'kinderwagen')], ['car', words('car', 'auto')],
  ['carrier', words('carrier', 'sling', 'trage', 'tragetuch')], ['arms', words('arms', 'arm')],
  ['bed', words('bed', 'bett', 'elternbett')], ['crib', words('crib', 'cot', 'babybett', 'beistellbett')],
]
const CONTENTS: [BottleContent, RegExp][] = [
  ['mixed', words('mixed', 'gemischt')], ['breastMilk', words('breast milk', 'breastmilk', 'expressed', 'muttermilch', 'mumi', 'bm')],
  ['formula', words('formula', 'pre', 'pulver')],
]
const UNITS: [MedicationUnit, RegExp][] = [
  ['drops', /\d\s*(?:drops?|tropfen|gtt)\b|(?:drops?|tropfen)\b/], ['mg', /\d\s*mg\b/], ['ml', /\d\s*ml\b/],
  ['piece', /\d\s*(?:pieces?|stuck|tablets?|tabletten?|zapfchen|suppository)\b/],
]
const METHODS: [TemperatureMethod, RegExp][] = [
  ['ear', words('ear', 'ohr')], ['forehead', words('forehead', 'stirn')], ['armpit', words('armpit', 'axillary', 'achsel', 'unterm arm')],
  ['rectal', words('rectal', 'rektal', 'po', 'bottom')],
]
const REACTIONS: [SolidsReaction, RegExp][] = [
  ['refused', words('refused', 'didn.?t like', 'verweigert', 'mochte nicht', 'wollte nicht')], ['rash', words('rash', 'ausschlag')],
  ['vomited', words('vomited', 'threw up', 'spit up', 'erbrochen', 'gespuckt')], ['liked', words('liked', 'loved', 'mochte', 'lecker', 'gern')],
]

const FILLER = words(
  'a', 'an', 'the', 'of', 'and', 'with', 'had', 'has', 'gave', 'given', 'got', 'baby', 'ml', 'mg', 'drops?', 'tropfen', 'pieces?', 'stuck',
  'ein', 'eine', 'einen', 'der', 'die', 'das', 'mit', 'und', 'hat', 'hatte', 'gegeben', 'bekommen', 'dose', 'dosis', 'med', 'meds', 'medicine',
  'medication', 'medikament', 'it', 'es', 'first time', 'zum ersten mal', 'erstes mal', 'ate', 'eaten', 'food', 'solids', 'beikost', 'gegessen', 'isst', 'meal',
)
const strip = (s: string, ...res: RegExp[]) => {
  let out = s
  for (const re of res) {
    const g = new RegExp(re.source, 'g')
    for (let prev = ''; prev !== out;) { prev = out; out = out.replace(g, ' ') }
  }
  return out.replace(/\d+(?:\.\d+)?/g, ' ').replace(/\s+/g, ' ').trim()
}
const titleCase = (s: string) => s.replace(/(^|\s)\S/g, (c) => c.toUpperCase())

// ---------------------------------------------------------------------------------------------

export interface ParseOptions {
  /** Used when a bottle entry doesn't say what's in it. */
  bottleContent?: BottleContent
}

export function parseEntry(text: string, now = Date.now(), opts: ParseOptions = {}): ParseResult | null {
  const original = text.trim()
  if (!original) return null
  // Side amounts are read before durations are cut out ("left 10 min right 5 min").
  const full = normalize(original)
  const { s, times } = takeTimes(full, now)
  const type = detectType(s)
  if (!type) return null
  const at = times.at ?? now
  const log = (input: Omit<LogInput, 'type'>): ParseResult => ({ action: 'log', input: { type, ...input } })
  const form = (input: Partial<LogInput> = {}): ParseResult => ({ action: 'form', input: { type, startedAt: at, payload: {}, ...input } })

  switch (type) {
    case 'note': {
      const body = original.replace(/^\s*(?:note|notiz)\s*:?\s*/i, '').trim()
      return body ? log({ startedAt: at, payload: {}, note: body }) : form()
    }

    case 'temperature': {
      const c = number(s, /(\d{2}(?:\.\d)?)/)
      const method = pick(s, METHODS, 'rectal')
      return c != null && c >= 30 && c <= 45 ? log({ startedAt: at, payload: { celsius: c, method } }) : form({ payload: { method } })
    }

    case 'growth': {
      const after = (...ws: string[]) => number(s, new RegExp(String.raw`(?:${ws.join('|')})\s*(\d+(?:\.\d+)?)`))
      const grams = number(s, /(\d{4,5}) ?g\b/)
      const kg = after('weight', 'weighs', 'weighed', 'gewicht', 'wiegt', 'gewogen') ?? number(s, /(\d+(?:\.\d+)?) ?kg\b/) ?? (grams != null ? grams / 1000 : null)
      const isHead = has(s, words('head', 'kopf', 'kopfumfang'))
      const head = after('head circumference', 'head', 'kopfumfang', 'kopf') ?? (isHead ? number(s, /(\d+(?:\.\d+)?) ?cm\b/) : null)
      const length = after('length', 'height', 'lange', 'grosse') ?? (!isHead ? number(s, /(\d+(?:\.\d+)?) ?cm\b/) : null)
      const payload = {
        weightG: kg != null && kg > 0 ? Math.round((kg > 100 ? kg / 1000 : kg) * 1000) : null,
        lengthCm: length, headCm: head,
        source: has(s, words('doctor', 'arzt', 'kinderarzt', 'arztin', 'kinderarztin', 'u\\d', 'u7a')) ? 'doctor' : 'home',
      }
      return payload.weightG ?? payload.lengthCm ?? payload.headCm ? log({ startedAt: at, payload }) : form({ payload: { source: payload.source } })
    }

    case 'bottle': {
      const ml = number(s, /(\d+(?:\.\d+)?) ?ml\b/) ?? number(s, /(\d{2,3})(?!\d)/)
      const content = pick(s, CONTENTS, opts.bottleContent ?? 'formula')
      return ml != null && ml > 0 && ml < 1000 ? log({ startedAt: at, amountMl: ml, payload: { content } }) : form({ payload: { content } })
    }

    case 'solids': {
      const foods = s.split(/\s+(?:and|und|plus)\s+|\s*\+\s*|\s*&\s*/)
        .map((f) => titleCase(strip(f, T.solids, FILLER, ...REACTIONS.map(([, re]) => re), words('at', 'um')))).filter(Boolean)
      const firstTime = has(s, words('first time', 'zum ersten mal', 'erstes mal', 'erstmals'))
      return log({ startedAt: at, payload: { foods, firstTime, reaction: pick(s, REACTIONS, 'none') } })
    }

    case 'diaper': {
      const wet = has(s, words('wet', 'pee', 'nass', 'pipi', 'urin')), dirty = has(s, words('dirty', 'poop', 'poo', 'pooped', 'voll', 'kacka', 'stuhl', 'stinker'))
      const kind: DiaperKind = has(s, words('mixed', 'both', 'beides', 'gemischt')) || (wet && dirty) ? 'mixed'
        : dirty ? 'dirty' : has(s, words('dry', 'trocken')) ? 'dry' : 'wet'
      return log({ startedAt: at, payload: { kind, colorNote: null } })
    }

    case 'medication': {
      const dose = number(s, /(\d+(?:\.\d+)?)/)
      const unit = pick(s, UNITS, 'ml')
      const name = titleCase(strip(s, FILLER, words('at', 'um')))
      const payload = { name, dose: dose ?? 0, unit }
      return name && dose != null && dose > 0 ? log({ startedAt: at, payload }) : form({ payload })
    }

    case 'sleep': {
      const location = pick(s, LOCATIONS, 'crib')
      if (times.end != null) return log({ startedAt: times.at!, endedAt: times.end, payload: { location } })
      if (times.duration != null) {
        const start = times.at ?? now - times.duration
        return log({ startedAt: start, endedAt: start + times.duration, payload: { location } })
      }
      if (has(s, STOP)) return { action: 'stop', type, at }
      if (has(s, PAST) && !has(s, START)) return form({ payload: { location } })
      return { action: 'start', type, at }
    }

    case 'breastfeed': {
      const { left, right, side } = sideMinutes(full)
      const total = (left ?? 0) + (right ?? 0)
      if (total > 0 || times.duration != null) {
        const l = total > 0 ? left ?? 0 : side !== 'right' ? times.duration! / MIN : 0
        const r = total > 0 ? right ?? 0 : side === 'right' ? times.duration! / MIN : 0
        const start = times.at ?? now - (l + r) * MIN
        const first: Side = left != null && right != null ? (full.search(/left|links|\bl\s*\d/) < full.search(/right|rechts|\br\s*\d/) ? 'left' : 'right') : side ?? 'left'
        return log({ startedAt: start, endedAt: start + (l + r) * MIN, payload: { ...manualBreastfeed(start, l, r, first) } })
      }
      if (has(s, STOP)) return { action: 'stop', type, at }
      if (has(s, PAST)) return form()
      return { action: 'start', type, at, side: side ?? undefined }
    }

    case 'pump': {
      const l = number(full, /(?:left|links)\s*(\d+)/) ?? number(full, /(\d+)\s*(?:ml\s*)?(?:left|links)/)
      const r = number(full, /(?:right|rechts)\s*(\d+)/) ?? number(full, /(\d+)\s*(?:ml\s*)?(?:right|rechts)/)
      if (l != null || r != null) {
        const payload = { leftML: l ?? 0, rightML: r ?? 0 }
        const end = times.end ?? (times.duration != null ? at + times.duration : null)
        return log({ startedAt: at, endedAt: end, amountMl: payload.leftML + payload.rightML, payload })
      }
      if (has(s, STOP)) return { action: 'stop', type, at }
      if (firstNumber(s) != null || has(s, PAST)) return form()
      return { action: 'start', type, at }
    }

    default:
      return null
  }
}
