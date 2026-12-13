import { Pencil, RotateCcw, Trash2 } from 'lucide-react'
import { t } from '../i18n'
import { restore, restoreVersion, softDelete } from '../domain/mutations'
import { changes, type FieldChange } from '../domain/rules'
import { ms, type BabyEvent, type Revision } from '../domain/types'
import { Avatar, SectionHead, Sheet } from './common'
import { useNow, useSnapshot, useStore, useUi } from './context'
import { fmtDateTime, fmtNum, fmtTime, optionName, OPTION_NAMES, summary, toothName, typeName } from './format'
import type { Pause, Tooth } from '../domain/payloads'
import { TypeIcon } from './icons'

const FIELD_NAMES: Record<string, string> = {
  startedAt: 'Start', endedAt: 'End', amountMl: 'Amount (ml)', note: 'Note',
  'payload.location': 'Where', 'payload.content': 'Content', 'payload.segments': 'Sides',
  'payload.foods': 'Foods', 'payload.firstTime': 'First time', 'payload.reaction': 'Reaction',
  'payload.leftML': 'Left (ml)', 'payload.rightML': 'Right (ml)', 'payload.kind': 'Kind', 'payload.colorNote': 'Colour / consistency',
  'payload.weightG': 'Weight (g)', 'payload.lengthCm': 'Length (cm)', 'payload.headCm': 'Head circumference (cm)',
  'payload.source': 'Measured by', 'payload.name': 'Name', 'payload.dose': 'Dose', 'payload.unit': 'Unit',
  'payload.celsius': 'Temperature (°C)', 'payload.method': 'Method',
  'payload.exam': 'Check-up', 'payload.vaccine': 'Vaccine', 'payload.product': 'Product', 'payload.batch': 'Batch number',
  'payload.pauses': 'Wakings', 'payload.symptoms': 'Symptoms', 'payload.severity': 'How bad', 'payload.milestone': 'Milestone',
  'payload.title': 'What happened?', 'payload.tooth': 'Tooth',
}

const ACTIONS: Record<Revision['action'], string> = {
  created: 'Created', edited: 'Edited', deleted: 'Deleted', restored: 'Restored', timerStopped: 'Timer stopped',
}

function show(field: string, v: unknown): string {
  if (v == null || v === '') return '—'
  if (field === 'startedAt' || field === 'endedAt') return fmtDateTime(ms(v as string))
  if (field === 'payload.segments') return Array.isArray(v) ? v.map((s: { side: string }) => optionName(s.side)).join(' → ') : '—'
  if (field === 'payload.pauses') {
    return Array.isArray(v) && v.length ? v.map((p: Pause) => `${fmtTime(ms(p.start))}–${p.end ? fmtTime(ms(p.end)) : '…'}`).join(', ') : '—'
  }
  if (field === 'payload.symptoms') return Array.isArray(v) && v.length ? v.map((x) => optionName(String(x))).join(', ') : '—'
  if (field === 'payload.tooth') return toothName(v as Tooth)
  if (typeof v === 'boolean') return v ? t('Yes') : t('No')
  if (typeof v === 'number') return fmtNum(v, 3)
  if (Array.isArray(v)) return v.join(', ')
  if (typeof v === 'string' && OPTION_NAMES[v]) return optionName(v)
  return String(v)
}

function Diff({ list }: { list: FieldChange[] }) {
  if (!list.length) return null
  return (
    <ul className="diff">
      {list.map((c) => (
        <li key={c.field}>
          <span className="muted">{t(FIELD_NAMES[c.field] ?? c.field)}:</span> <s>{show(c.field, c.old)}</s> → {show(c.field, c.new)}
        </li>
      ))}
    </ul>
  )
}

export function EventDetail({ eventId, onClose }: { eventId: string; onClose: () => void }) {
  const snap = useSnapshot()
  const store = useStore()
  const ui = useUi()
  const now = useNow(5000)
  const e = snap.events.find((x) => x.id === eventId)
  if (!e) return null
  const revs = snap.revisionsByEvent.get(e.id) ?? []
  const after = (i: number): BabyEvent => revs[i + 1]?.snapshot ?? e

  const del = async () => {
    if (!(await ui.confirm({ title: t('Delete this entry?'), message: t('You can restore it later from Settings → Recently deleted.'), ok: t('Delete'), danger: true }))) return
    store.apply(softDelete(e, store.ctx()))
    ui.toast(t('Deleted'), () => { const cur = store.event(e.id); if (cur) store.apply(restore(cur, store.ctx())) })
    onClose()
  }

  return (
    <Sheet title={typeName(e.type)} onClose={onClose}>
      <div className="card stack">
        <div className="detail-head">
          <TypeIcon type={e.type} size="lg" />
          <div className="grow">
            <div className="detail-title">{summary(e, now)}</div>
            <div className="muted small">{fmtDateTime(ms(e.startedAt))}{e.endedAt ? ` – ${fmtDateTime(ms(e.endedAt))}` : ''}</div>
          </div>
        </div>
        <p className="muted small">
          {t('Logged by {who}', { who: store.member(e.createdBy)?.displayName ?? '?' })}
          {e.updatedBy !== e.createdBy && ` · ${t('last changed by {who}', { who: store.member(e.updatedBy)?.displayName ?? '?' })}`}
        </p>
      </div>
      {e.note && <p className="note">{e.note}</p>}
      {e.deletedAt && <p className="warn-text">{t('This entry is deleted.')}</p>}

      <div className="btn-row">
        {e.deletedAt ? (
          <button className="btn primary" onClick={() => { store.apply(restore(e, store.ctx())); ui.toast(t('Restored')) }}><RotateCcw size={18} />{t('Restore')}</button>
        ) : (
          <>
            <button className="btn surface" onClick={() => { onClose(); ui.openForm(e.type, e.id) }}><Pencil size={17} />{t('Edit')}</button>
            <button className="btn danger" onClick={del}><Trash2 size={17} />{t('Delete')}</button>
          </>
        )}
      </div>

      <section>
      <SectionHead title={t('History')} />
      <ul className="history card">
        {[...revs.keys()].reverse().map((i) => {
          const r = revs[i]
          const diff = r.action === 'edited' || r.action === 'timerStopped' ? (r.snapshot ? changes(r.snapshot, after(i)) : []) : []
          return (
            <li key={r.id}>
              <Avatar member={store.member(r.by)} />
              <div className="grow">
                <div className="history-head">
                  <b>{t(ACTIONS[r.action])}</b>
                  <span className="muted small">{fmtDateTime(ms(r.at))}</span>
                  {r.reason?.startsWith('mergedDuplicateOf:') && <span className="muted small">· {t('merged duplicate')}</span>}
                </div>
                <Diff list={diff} />
                {r.action === 'edited' && r.snapshot && !e.deletedAt && (
                  <button className="link" onClick={() => {
                    store.apply(restoreVersion(e, r, store.ctx()))
                    ui.toast(t('Earlier version restored'))
                  }}>{t('Restore this earlier version')}</button>
                )}
              </div>
            </li>
          )
        })}
        {!revs.length && <li className="muted">{t('No history yet.')}</li>}
      </ul>
      </section>
    </Sheet>
  )
}
