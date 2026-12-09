import { useState } from 'react'
import { t } from '../i18n'
import { addDays, daySummary, startOfDay } from '../domain/rules'
import { ms, type BabyEvent, type EventType } from '../domain/types'
import { Avatar } from './common'
import { useNow, useSnapshot, useStore, useUi } from './context'
import { fmtDay, fmtDuration, fmtNum, fmtTime, ICONS, summary, typeName } from './format'

const FILTERS: { label: string; types: EventType[] | null }[] = [
  { label: 'All', types: null },
  { label: 'Feeds', types: ['breastfeed', 'bottle', 'solids'] },
  { label: 'Sleep', types: ['sleep'] },
  { label: 'Diapers', types: ['diaper'] },
  { label: 'Health', types: ['growth', 'medication', 'temperature'] },
  { label: 'Pump', types: ['pump'] },
  { label: 'Notes', types: ['note'] },
]

export function EventRow({ e, now }: { e: BabyEvent; now: number }) {
  const store = useStore()
  const ui = useUi()
  const edited = store.getSnapshot().revisionsByEvent.get(e.id)?.some((r) => r.action === 'edited') ?? false
  return (
    <li className="event-row" onClick={() => ui.openDetail(e.id)}>
      <span className="event-icon">{ICONS[e.type]}</span>
      <div className="grow">
        <div className="event-title">
          {typeName(e.type)}
          {e.isRunning && <span className="pill">{t('running')}</span>}
          {edited && <span className="muted small"> · {t('edited')}</span>}
        </div>
        <div className="muted">{summary(e, now)}</div>
        {e.note && e.type !== 'note' && <div className="muted small">“{e.note}”</div>}
      </div>
      <div className="event-meta">
        <span>{fmtTime(ms(e.startedAt))}</span>
        <Avatar member={store.member(e.createdBy)} />
      </div>
    </li>
  )
}

export function Timeline() {
  const snap = useSnapshot()
  const now = useNow(30_000)
  const [filter, setFilter] = useState(0)
  const [days, setDays] = useState(7)
  const types = FILTERS[filter].types
  const visible = snap.events.filter((e) => !e.deletedAt)
  const shown = visible.filter((e) => !types || types.includes(e.type))
  const oldest = visible.length ? ms(visible[visible.length - 1].startedAt) : now
  const from = addDays(startOfDay(now), -(days - 1))

  const groups: { day: number; events: BabyEvent[] }[] = []
  for (let day = startOfDay(now); day >= from; day = addDays(day, -1)) {
    const next = addDays(day, 1)
    const events = shown.filter((e) => ms(e.startedAt) >= day && ms(e.startedAt) < next)
    if (events.length) groups.push({ day, events })
  }

  return (
    <div className="screen">
      <div className="chips scroll">
        {FILTERS.map((f, i) => (
          <button key={f.label} className={`chip ${i === filter ? 'on' : ''}`} onClick={() => setFilter(i)}>{t(f.label)}</button>
        ))}
      </div>
      {!groups.length && <p className="empty">{t('Nothing logged in this period.')}</p>}
      {groups.map(({ day, events }) => {
        const s = daySummary(day, visible, now)
        return (
          <section key={day}>
            <h3 className="day-head">
              <span>{fmtDay(day, now)}</span>
              <span className="muted small">
                {t('{n} feeds', { n: s.feedCount })} · {fmtNum(s.bottleMl)} ml · {fmtDuration(s.sleepMs)} {t('sleep')} · {t('{n} diapers', { n: s.diaperCount })}
              </span>
            </h3>
            <ul className="list">{events.map((e) => <EventRow key={e.id} e={e} now={now} />)}</ul>
          </section>
        )
      })}
      {oldest < from && <button className="btn wide" onClick={() => setDays(days + 7)}>{t('Load older')}</button>}
    </div>
  )
}
