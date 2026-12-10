// Medications with their dosing rules: the status on Today, the list on the Health tab, and the check
// before logging a dose. The parents enter interval and maximum from the leaflet or the paediatrician.

import { useState } from 'react'
import { Pill, Plus } from 'lucide-react'
import { t } from '../i18n'
import { checkDose, medStatus } from '../domain/medication'
import { MEDICATION_UNITS } from '../domain/payloads'
import type { MedicationDef } from '../domain/settings'
import { ms, type BabyEvent } from '../domain/types'
import { useSettings } from './actions'
import { Field, SectionHead, Select, Sheet } from './common'
import { useNow, useSnapshot, useUi, type Ui } from './context'
import { fmtDateTime, fmtNum, fmtTime, optionName, parseNum } from './format'
import { hueStyle } from './icons'

const DAY = 86_400_000

/** Asks before a dose that comes too soon or goes over the daily maximum. True = go ahead. */
export async function confirmDose(ui: Ui, def: MedicationDef, events: BabyEvent[], at: number, ignoreId?: string): Promise<boolean> {
  const c = checkDose(def, events, at, ignoreId)
  if (!c.tooSoon && c.overMax == null) return true
  const parts = [
    c.tooSoon ? t('The last dose was at {time}; {name} needs at least {h} hours between doses.', { time: fmtDateTime(ms(c.tooSoon.startedAt)), name: def.name, h: fmtNum(def.intervalH, 1) }) : '',
    c.overMax != null ? t('This would be dose {n} within 24 hours; the maximum is {max}.', { n: c.overMax, max: def.maxPer24h! }) : '',
  ]
  return ui.confirm({ title: t('Check the dose'), message: parts.filter(Boolean).join(' '), ok: t('Log anyway'), danger: true })
}

function StatusLine({ def, now }: { def: MedicationDef; now: number }) {
  const snap = useSnapshot()
  const s = medStatus(def, snap.events, now)
  if (!s.last) return <span className="event-sub">{t('Not given yet')}</span>
  const ready = s.nextAt != null && s.nextAt <= now
  return (
    <span className="event-sub">
      {t('Last {time}', { time: fmtDateTime(ms(s.last.startedAt)) })}
      {' · '}
      {ready ? <b className="ok-text">{t('possible again')}</b> : <b>{t('next from {time}', { time: fmtTime(s.nextAt!) })}</b>}
      {def.maxPer24h != null && ` · ${t('{n} of {max} in 24 h', { n: s.count24h, max: def.maxPer24h })}`}
    </span>
  )
}

const giveInput = (def: MedicationDef) => ({ type: 'medication' as const, startedAt: Date.now(), payload: { name: def.name, dose: def.dose ?? 0, unit: def.unit } })

/** Today: medications given in the last 24 hours, with when the next dose is possible. */
export function MedicationToday() {
  const snap = useSnapshot()
  const ui = useUi()
  const now = useNow(60_000)
  const { settings } = useSettings()
  const active = settings.medications.filter((d) => {
    const last = medStatus(d, snap.events, now).last
    return last && now - ms(last.startedAt) < DAY
  })
  if (!active.length) return null
  return (
    <section className="card stack" style={hueStyle('medication')}>
      <div className="status-top">
        <span className="type-icon sm" style={hueStyle('medication')}><Pill size={16} /></span>
        <span className="status-label">{t('Medication')}</span>
      </div>
      {active.map((d) => (
        <div key={d.id} className="tap" onClick={() => ui.openForm('medication', undefined, giveInput(d))}>
          <div className="event-title">{d.name}</div>
          <StatusLine def={d} now={now} />
        </div>
      ))}
    </section>
  )
}

/** Health tab: the family's medications, their rules, and when the next dose is possible. */
export function MedicationManager() {
  const ui = useUi()
  const now = useNow(60_000)
  const { settings, saveSettings } = useSettings()
  const [editing, setEditing] = useState<MedicationDef | 'new' | null>(null)
  return (
    <section>
      <SectionHead title={t('Medications')}>
        <button className="link small-link" onClick={() => setEditing('new')}><Plus size={16} />{t('Add')}</button>
      </SectionHead>
      {settings.medications.length ? (
        <ul className="list">
          {settings.medications.map((d) => (
            <li key={d.id} className="event-row">
              <div className="grow tap" onClick={() => setEditing(d)}>
                <div className="event-title">{d.name}{d.dose ? <span className="tag">{fmtNum(d.dose, 2)} {optionName(d.unit)}</span> : null}</div>
                <div className="event-sub small">
                  {t('every {h} h', { h: fmtNum(d.intervalH, 1) })}{d.maxPer24h != null ? ` · ${t('max. {n} per 24 h', { n: d.maxPer24h })}` : ''}
                </div>
                <StatusLine def={d} now={now} />
              </div>
              <button className="btn sm" onClick={() => ui.openForm('medication', undefined, giveInput(d))}>{t('Give')}</button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">{t('Add the medications you give (e.g. a fever medicine) with the interval and daily maximum from the leaflet or your paediatrician. The app then warns before a dose that comes too soon and shows when the next one is possible.')}</p>
      )}
      {editing && (
        <MedicationEditor def={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSave={async (next, remove) => {
          const others = settings.medications.filter((m) => editing === 'new' || m.id !== editing.id)
          await saveSettings({ ...settings, medications: remove ? others : [...others, next] })
          ui.toast(t('Saved'))
        }} />
      )}
    </section>
  )
}

function MedicationEditor({ def, onClose, onSave }: { def: MedicationDef | null; onClose: () => void; onSave: (d: MedicationDef, remove?: boolean) => Promise<void> }) {
  const ui = useUi()
  const [d, setD] = useState({
    name: def?.name ?? '', dose: def?.dose != null ? String(def.dose) : '', unit: def?.unit ?? 'ml',
    intervalH: def ? String(def.intervalH) : '', maxPer24h: def?.maxPer24h != null ? String(def.maxPer24h) : '', remind: def?.remind ?? false,
  })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null)
    try { await fn(); onClose() } catch (err) { setError((err as Error).message) }
    setBusy(false)
  }
  const save = () => {
    const interval = parseNum(d.intervalH), max = d.maxPer24h.trim() ? parseNum(d.maxPer24h) : null, dose = d.dose.trim() ? parseNum(d.dose) : null
    if (!d.name.trim()) return setError(t('Please enter the medication name.'))
    if (!(interval > 0 && interval <= 72)) return setError(t('Please enter the hours between doses.'))
    if (max != null && !(Number.isInteger(max) && max >= 1 && max <= 24)) return setError(t('Please check the maximum per 24 hours.'))
    if (dose != null && !(dose > 0)) return setError(t('Please check the dose.'))
    run(() => onSave({ id: def?.id ?? crypto.randomUUID(), name: d.name.trim(), dose, unit: d.unit, intervalH: interval, maxPer24h: max, remind: d.remind }))
  }
  return (
    <Sheet title={def ? def.name : t('Add medication')} onClose={onClose}
      footer={<button className="btn big primary wide" disabled={busy} onClick={save}>{t('Save')}</button>}>
      <div className="form">
        <Field label={t('Name')}><input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder={t('e.g. Paracetamol suppository')} /></Field>
        <div className="fields-2">
          <Field label={t('Usual dose')}><input inputMode="decimal" value={d.dose} onChange={(e) => setD({ ...d, dose: e.target.value })} /></Field>
          <Field label={t('Unit')}><Select value={d.unit} options={MEDICATION_UNITS} onChange={(unit) => setD({ ...d, unit })} label={optionName} /></Field>
        </div>
        <div className="fields-2">
          <Field label={t('Hours between doses')}><input inputMode="decimal" value={d.intervalH} onChange={(e) => setD({ ...d, intervalH: e.target.value })} placeholder="6" /></Field>
          <Field label={t('Max. per 24 h')}><input inputMode="numeric" value={d.maxPer24h} onChange={(e) => setD({ ...d, maxPer24h: e.target.value })} placeholder={t('optional')} /></Field>
        </div>
        <label className="toggle">{t('Notify when the next dose is possible')}<input type="checkbox" checked={d.remind} onChange={(e) => setD({ ...d, remind: e.target.checked })} /></label>
        <p className="hint">{t('Use the interval and maximum from the leaflet or from your paediatrician. They depend on the medicine and the baby’s weight.')}</p>
        {error && <p className="error-box">{error}</p>}
        {def && (
          <button className="btn danger wide" disabled={busy} onClick={async () => {
            if (await ui.confirm({ title: t('Remove {name}?', { name: def.name }), message: t('Entries already logged stay.'), ok: t('Remove'), danger: true })) run(() => onSave(def, true))
          }}>{t('Remove')}</button>
        )}
      </div>
    </Sheet>
  )
}
