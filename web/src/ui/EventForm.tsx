import { useState } from 'react'
import { t } from '../i18n'
import { updateEvent } from '../domain/mutations'
import {
  BOTTLE_CONTENTS, DIAPER_KINDS, EXAMS, GROWTH_SOURCES, MEDICATION_UNITS, SIDES, SLEEP_LOCATIONS, SOLIDS_REACTIONS, TEMPERATURE_METHODS,
  VACCINES, implausibleGrowth, manualBreastfeed, readBottle, readBreastfeed, readCheckup, readDiaper, readGrowth, readMedication, readPump,
  readSleep, readSolids, readTemperature, readVaccination, sideMs,
  type BottleContent, type DiaperKind, type Exam, type GrowthPayload, type GrowthSource, type MedicationUnit, type Side, type SleepLocation,
  type SolidsReaction, type TemperatureMethod, type Vaccine,
} from '../domain/payloads'
import { newEvent, type LogInput } from '../domain/mutations'
import { iso, ms, type BabyEvent, type EventType } from '../domain/types'
import { FEVER_C } from '../domain/charts'
import { ageDays } from '../domain/growth'
import { findMedication } from '../domain/medication'
import { bottleChoices } from '../domain/settings'
import { useActions, useSettings } from './actions'
import { Field, Group, Segmented, Select, Sheet } from './common'
import { useStore, useUi } from './context'
import { fromInput, fmtNum, optionName, parseNum, toInput, typeName } from './format'
import { confirmDose } from './Medications'

interface Draft {
  start: string; end: string; note: string; amountMl: string
  location: SleepLocation; content: BottleContent
  foods: string; firstTime: boolean; reaction: SolidsReaction
  leftMin: string; rightMin: string; firstSide: Side
  leftML: string; rightML: string
  kind: DiaperKind; colorNote: string
  weightKg: string; lengthCm: string; headCm: string; source: GrowthSource
  medName: string; dose: string; unit: MedicationUnit
  celsius: string; method: TemperatureMethod
  exam: Exam
  vaccine: Vaccine; doseNo: string; product: string; batch: string
}

const str = (n: number | null | undefined, digits = 2) => (n == null || !isFinite(n) ? '' : String(Number(n.toFixed(digits))))

function draftOf(e: BabyEvent | undefined, type: EventType): Draft {
  const now = Date.now()
  const p = e?.payload ?? {}
  const bf = readBreastfeed(p), g = readGrowth(p), med = readMedication(p), temp = readTemperature(p), pump = readPump(p)
  const solids = readSolids(p), diaper = readDiaper(p), vac = readVaccination(p)
  const timed = type === 'sleep' || type === 'breastfeed' || type === 'pump'
  return {
    start: toInput(e ? ms(e.startedAt) : timed ? now - 30 * 60_000 : now),
    end: e?.endedAt ? toInput(ms(e.endedAt)) : !e && timed ? toInput(now) : '',
    note: e?.note ?? '',
    amountMl: e?.amountMl ? String(e.amountMl) : '',
    location: readSleep(p).location,
    content: readBottle(p).content,
    foods: solids.foods.join(', '), firstTime: solids.firstTime, reaction: solids.reaction,
    leftMin: e ? str(sideMs(bf, 'left') / 60_000, 0) : '', rightMin: e ? str(sideMs(bf, 'right') / 60_000, 0) : '',
    firstSide: bf.segments[0]?.side ?? 'left',
    leftML: e ? str(pump.leftML) : '', rightML: e ? str(pump.rightML) : '',
    kind: diaper.kind, colorNote: diaper.colorNote ?? '',
    weightKg: str(g.weightG != null ? g.weightG / 1000 : null, 3), lengthCm: str(g.lengthCm, 1), headCm: str(g.headCm, 1), source: g.source,
    medName: med.name, dose: e && med.dose ? str(med.dose) : '', unit: med.unit,
    celsius: e && temp.celsius ? str(temp.celsius, 1) : '', method: temp.method,
    exam: readCheckup(p).exam,
    vaccine: vac.vaccine, doseNo: vac.dose ? String(vac.dose) : '', product: vac.product, batch: vac.batch,
  }
}

type Built = { startedAt: number; endedAt: number | null; amountMl: number; payload: Record<string, unknown>; note: string | null }

function build(type: EventType, d: Draft, original: BabyEvent | undefined): Built | string {
  const startedAt = fromInput(d.start)
  if (!isFinite(startedAt)) return t('Please enter a time.')
  const running = original?.isRunning ?? false
  let endedAt: number | null = running ? null : d.end ? fromInput(d.end) : null
  if (endedAt != null && !(endedAt >= startedAt)) return t('The end must be after the start.')
  if (startedAt > Date.now() + 5 * 60_000) return t('The time is in the future.')
  const note = d.note.trim() || null
  const opt = (v: string) => (v.trim() ? parseNum(v) : null)
  const req = (v: string) => parseNum(v)

  switch (type) {
    case 'sleep':
      if (!running && endedAt == null) return t('Please enter when the sleep ended.')
      return { startedAt, endedAt, amountMl: 0, payload: { location: d.location }, note }
    case 'breastfeed': {
      if (running) return { startedAt, endedAt, amountMl: 0, payload: original!.payload, note }
      const left = opt(d.leftMin) ?? 0, right = opt(d.rightMin) ?? 0
      if (!(left >= 0 && right >= 0) || left + right <= 0) return t('Please enter the minutes per side.')
      const before = original ? draftOf(original, type) : null
      const unchanged = before && before.start === d.start && before.leftMin === d.leftMin && before.rightMin === d.rightMin && before.firstSide === d.firstSide
      const payload = unchanged ? original!.payload : { ...manualBreastfeed(startedAt, left, right, d.firstSide) }
      endedAt = unchanged && original!.endedAt ? ms(original!.endedAt) : startedAt + (left + right) * 60_000
      return { startedAt, endedAt, amountMl: 0, payload, note }
    }
    case 'bottle': {
      const ml = req(d.amountMl)
      if (!(ml > 0 && ml < 1000)) return t('Please enter the amount in ml.')
      return { startedAt, endedAt: null, amountMl: ml, payload: { content: d.content }, note }
    }
    case 'solids': {
      const foods = d.foods.split(',').map((f) => f.trim()).filter(Boolean)
      return { startedAt, endedAt: null, amountMl: 0, payload: { foods, firstTime: d.firstTime, reaction: d.reaction }, note }
    }
    case 'pump': {
      const l = opt(d.leftML) ?? 0, r = opt(d.rightML) ?? 0
      if (!(l >= 0 && r >= 0)) return t('Please enter the amount in ml.')
      return { startedAt, endedAt, amountMl: l + r, payload: { leftML: l, rightML: r }, note }
    }
    case 'diaper':
      return { startedAt, endedAt: null, amountMl: 0, payload: { kind: d.kind, colorNote: d.colorNote.trim() || null }, note }
    case 'growth': {
      const kg = opt(d.weightKg), len = opt(d.lengthCm), head = opt(d.headCm)
      if ([kg, len, head].some((v) => v != null && !(v > 0))) return t('Please check the numbers.')
      if (kg == null && len == null && head == null) return t('Enter at least one measurement.')
      const payload: GrowthPayload = { weightG: kg != null ? Math.round(kg * 1000) : null, lengthCm: len, headCm: head, source: d.source }
      return { startedAt, endedAt: null, amountMl: 0, payload: { ...payload }, note }
    }
    case 'medication': {
      const dose = req(d.dose)
      if (!d.medName.trim()) return t('Please enter the medication name.')
      if (!(dose > 0)) return t('Please enter the dose.')
      return { startedAt, endedAt: null, amountMl: 0, payload: { name: d.medName.trim(), dose, unit: d.unit }, note }
    }
    case 'temperature': {
      const c = req(d.celsius)
      if (!(c >= 30 && c <= 45)) return t('Please enter a temperature between 30 and 45 °C.')
      return { startedAt, endedAt: null, amountMl: 0, payload: { celsius: c, method: d.method }, note }
    }
    case 'note':
      if (!note) return t('Please write a note.')
      return { startedAt, endedAt: null, amountMl: 0, payload: {}, note }
    case 'checkup':
      return { startedAt, endedAt: null, amountMl: 0, payload: { exam: d.exam }, note }
    case 'vaccination': {
      const dose = opt(d.doseNo)
      if (dose != null && !(Number.isInteger(dose) && dose >= 1 && dose <= 9)) return t('Please check the dose number.')
      return { startedAt, endedAt: null, amountMl: 0, payload: { vaccine: d.vaccine, dose, product: d.product.trim(), batch: d.batch.trim() }, note }
    }
  }
}

/** `prefill` starts a new entry with these values (from typed text or the check-ups screen). */
export function EventForm({ type, eventId, prefill, onClose }: { type: EventType; eventId?: string; prefill?: LogInput; onClose: () => void }) {
  const store = useStore()
  const ui = useUi()
  const { log } = useActions()
  const { settings } = useSettings()
  const original = eventId ? store.event(eventId) : undefined
  const [d, setD] = useState<Draft>(() => draftOf(original ?? (prefill ? newEvent(prefill, store.ctx()) : undefined), type))
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }))
  const running = original?.isRunning ?? false

  const text = (k: keyof Draft, label: string, mode: 'decimal' | 'numeric' | 'text' = 'decimal', placeholder?: string) => (
    <Field label={label}>
      <input inputMode={mode} value={d[k] as string} placeholder={placeholder} onChange={(e) => set(k, e.target.value as never)} />
    </Field>
  )

  const growthWarnings = type === 'growth' ? (() => {
    const b = build(type, d, original)
    return typeof b === 'string' ? [] : implausibleGrowth(readGrowth(b.payload))
  })() : []

  const save = async () => {
    const b = build(type, d, original)
    if (typeof b === 'string') { setError(b); return }
    if (original) {
      const next: BabyEvent = {
        ...original, startedAt: iso(b.startedAt), endedAt: b.endedAt != null ? iso(b.endedAt) : null,
        amountMl: b.amountMl, payload: b.payload, note: b.note,
      }
      const m = updateEvent(original, next, store.ctx())
      store.apply(m)
      if (m) ui.toast(t('Saved'))
      onClose()
      return
    }
    // A medication with dosing rules gets the interval / daily maximum check instead of the generic one.
    const def = type === 'medication' ? findMedication(settings.medications, d.medName) : undefined
    if (def && !(await confirmDose(ui, def, store.getSnapshot().events, b.startedAt))) return
    if (await log({ type, ...b }, !!def)) onClose()
  }

  const timed = type === 'sleep' || type === 'breastfeed' || type === 'pump'
  const showEnd = (type === 'sleep' || type === 'pump') && !running

  return (
    <Sheet title={original ? t('Edit {type}', { type: typeName(type) }) : typeName(type)} onClose={onClose}
      footer={<button type="submit" form="event-form" className="btn big primary wide">{original ? t('Save') : t('Log')}</button>}>
      <form id="event-form" className="form" onSubmit={(e) => { e.preventDefault(); save() }}>
        <div className="stack">
          <Field label={timed ? t('Start') : type === 'checkup' || type === 'vaccination' ? t('Date') : t('Time')}>
            <input type="datetime-local" value={d.start} disabled={running && type === 'breastfeed'} onChange={(e) => set('start', e.target.value)} />
          </Field>
          {showEnd && (
            <Field label={t('End')}>
              <input type="datetime-local" value={d.end} onChange={(e) => set('end', e.target.value)} />
            </Field>
          )}
        </div>

        {type === 'sleep' && (
          <Field label={t('Where')}>
            <Select value={d.location} options={SLEEP_LOCATIONS} onChange={(v) => set('location', v)} label={optionName} />
          </Field>
        )}
        {type === 'breastfeed' && !running && (
          <>
            <Group label={t('First side')}><Segmented options={SIDES} value={d.firstSide} onChange={(v) => set('firstSide', v)} label={optionName} /></Group>
            <div className="fields-2">
              {text('leftMin', t('Left (min)'), 'numeric')}
              {text('rightMin', t('Right (min)'), 'numeric')}
            </div>
          </>
        )}
        {type === 'bottle' && (
          <>
            <div className="stack">
              {text('amountMl', t('Amount (ml)'), 'numeric')}
              <div className="segmented">
                {bottleChoices(settings, store.getSnapshot().events).map((v) => (
                  <button key={v} type="button" className={d.amountMl === String(v) ? 'on' : ''} onClick={() => set('amountMl', String(v))}>{v}</button>
                ))}
              </div>
            </div>
            <Group label={t('Content')}><Segmented options={BOTTLE_CONTENTS} value={d.content} onChange={(v) => set('content', v)} label={optionName} /></Group>
          </>
        )}
        {type === 'solids' && (
          <>
            {text('foods', t('Foods (comma-separated)'), 'text', t('e.g. carrot, apple'))}
            <label className="toggle">{t('First time')}<input type="checkbox" checked={d.firstTime} onChange={(e) => set('firstTime', e.target.checked)} /></label>
            <Field label={t('Reaction')}>
              <Select value={d.reaction} options={SOLIDS_REACTIONS} onChange={(v) => set('reaction', v)} label={optionName} />
            </Field>
          </>
        )}
        {type === 'pump' && !running && (
          <div className="fields-2">
            {text('leftML', t('Left (ml)'), 'numeric')}
            {text('rightML', t('Right (ml)'), 'numeric')}
          </div>
        )}
        {type === 'diaper' && (
          <>
            <Group label={t('Kind')}><Segmented options={DIAPER_KINDS} value={d.kind} onChange={(v) => set('kind', v)} label={optionName} /></Group>
            {text('colorNote', t('Colour / consistency'), 'text')}
          </>
        )}
        {type === 'growth' && (
          <>
            {text('weightKg', t('Weight (kg)'))}
            <div className="fields-2">
              {text('lengthCm', t('Length (cm)'))}
              {text('headCm', t('Head circumference (cm)'))}
            </div>
            <Group label={t('Measured by')}><Segmented options={GROWTH_SOURCES} value={d.source} onChange={(v) => set('source', v)} label={optionName} /></Group>
            {growthWarnings.length > 0 && <p className="warn-text">{t('Some values look unusual. Please double-check them.')}</p>}
          </>
        )}
        {type === 'medication' && (
          <>
            {settings.medications.length > 0 && (
              <div className="chips">
                {settings.medications.map((m) => (
                  <button key={m.id} type="button" className={`chip ${d.medName.trim().toLowerCase() === m.name.toLowerCase() ? 'on' : ''}`}
                    onClick={() => setD((x) => ({ ...x, medName: m.name, dose: m.dose != null ? String(m.dose) : x.dose, unit: m.unit }))}>{m.name}</button>
                ))}
              </div>
            )}
            {text('medName', t('Name'), 'text')}
            <div className="fields-2">
              {text('dose', t('Dose'))}
              <Field label={t('Unit')}>
                <Select value={d.unit} options={MEDICATION_UNITS} onChange={(v) => set('unit', v)} label={optionName} />
              </Field>
            </div>
          </>
        )}
        {type === 'temperature' && (
          <>
            <div className="fields-2">
              {text('celsius', t('Temperature (°C)'))}
              <Field label={t('Method')}>
                <Select value={d.method} options={TEMPERATURE_METHODS} onChange={(v) => set('method', v)} label={optionName} />
              </Field>
            </div>
            {parseNum(d.celsius) >= FEVER_C && parseNum(d.celsius) <= 45 && (
              <p className="warn-text">
                {ageDays(store.baby.birthDate, Date.now()) < 91
                  ? t('Fever ({c} °C). Babies under 3 months with a fever should be seen by a doctor straight away.', { c: fmtNum(parseNum(d.celsius), 1) })
                  : t('Fever ({c} °C).', { c: fmtNum(parseNum(d.celsius), 1) })}
              </p>
            )}
          </>
        )}

        {type === 'checkup' && (
          <Field label={t('Check-up')}>
            <Select value={d.exam} options={EXAMS} onChange={(v) => set('exam', v)} label={(v) => v} />
          </Field>
        )}
        {type === 'vaccination' && (
          <>
            <Field label={t('Vaccine')}>
              <Select value={d.vaccine} options={VACCINES} onChange={(v) => set('vaccine', v)} label={optionName} />
            </Field>
            <div className="fields-2">
              {text('doseNo', t('Dose number'), 'numeric', t('e.g. 1'))}
              {text('batch', t('Batch number'), 'text')}
            </div>
            {text('product', t('Product (optional)'), 'text', t('e.g. Hexyon'))}
          </>
        )}

        <Field label={t('Note')}>
          <textarea rows={type === 'note' ? 5 : 2} value={d.note} onChange={(e) => set('note', e.target.value)} />
        </Field>

        {error && <p className="error-box">{error}</p>}
      </form>
    </Sheet>
  )
}
