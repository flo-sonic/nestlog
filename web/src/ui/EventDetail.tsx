import { t } from '../i18n'
import { restore, restoreVersion, softDelete } from '../domain/mutations'
import { changes, type FieldChange } from '../domain/rules'
import { ms, type BabyEvent, type Revision } from '../domain/types'
import { Avatar, Sheet } from './common'
import { useNow, useSnapshot, useStore, useUi } from './context'
import { fmtDateTime, fmtNum, ICONS, optionName, OPTION_NAMES, summary, typeName } from './format'

const FIELD_NAMES: Record<string, string> = {
  startedAt: 'Start', endedAt: 'End', amountMl: 'Amount (ml)', note: 'Note',
  'payload.location': 'Where', 'payload.content': 'Content', 'payload.segments': 'Sides',
  'payload.foods': 'Foods', 'payload.firstTime': 'First time', 'payload.reaction': 'Reaction',
  'payload.leftML': 'Left (ml)', 'payload.rightML': 'Right (ml)', 'payload.kind': 'Kind', 'payload.colorNote': 'Colour / consistency',
  'payload.weightG': 'Weight (g)', 'payload.lengthCm': 'Length (cm)', 'payload.headCm': 'Head circumference (cm)',
  'payload.source': 'Measured by', 'payload.name': 'Name', 'payload.dose': 'Dose', 'payload.unit': 'Unit',
  'payload.celsius': 'Temperature (°C)', 'payload.method': 'Method',
}

const ACTIONS: Record<Revision['action'], string> = {
  created: 'Created', edited: 'Edited', deleted: 'Deleted', restored: 'Restored', timerStopped: 'Timer stopped',
}

function show(field: string, v: unknown): string {
  if (v == null || v === '') return '—'
  if (field === 'startedAt' || field === 'endedAt') return fmtDateTime(ms(v as string))
  if (field === 'payload.segments') return Array.isArray(v) ? v.map((s: { side: string }) => optionName(s.side)).join(' → ') : '—'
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
      <div className="detail-head">
        <span className="event-icon big">{ICONS[e.type]}</span>
        <div>
          <div className="event-title">{summary(e, now)}</div>
          <div className="muted">{fmtDateTime(ms(e.startedAt))}{e.endedAt ? ` – ${fmtDateTime(ms(e.endedAt))}` : ''}</div>
        </div>
      </div>
      {e.note && <p className="note">{e.note}</p>}
      <p className="muted small">
        {t('Logged by {who}', { who: store.member(e.createdBy)?.displayName ?? '?' })}
        {e.updatedBy !== e.createdBy && ` · ${t('last changed by {who}', { who: store.member(e.updatedBy)?.displayName ?? '?' })}`}
      </p>
      {e.deletedAt && <p className="warn-text">{t('This entry is deleted.')}</p>}

      <div className="row">
        {e.deletedAt ? (
          <button className="btn primary" onClick={() => { store.apply(restore(e, store.ctx())); ui.toast(t('Restored')) }}>{t('Restore')}</button>
        ) : (
          <>
            <button className="btn" onClick={() => { onClose(); ui.openForm(e.type, e.id) }}>{t('Edit')}</button>
            <button className="btn danger" onClick={del}>{t('Delete')}</button>
          </>
        )}
      </div>

      <h3>{t('History')}</h3>
      <ul className="history">
        {[...revs.keys()].reverse().map((i) => {
          const r = revs[i]
          const diff = r.action === 'edited' || r.action === 'timerStopped' ? (r.snapshot ? changes(r.snapshot, after(i)) : []) : []
          return (
            <li key={r.id}>
              <div className="row tight">
                <Avatar member={store.member(r.by)} />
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
            </li>
          )
        })}
        {!revs.length && <li className="muted">{t('No history yet.')}</li>}
      </ul>
    </Sheet>
  )
}
