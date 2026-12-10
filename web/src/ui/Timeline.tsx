import { useState } from 'react'
import { CalendarX2, ChevronDown, TrendingDown, TrendingUp } from 'lucide-react'
import { t } from '../i18n'
import { highlights, weeklyReport, type Metric, type MetricKey } from '../domain/insights'
import { addDays, daySummary, startOfDay } from '../domain/rules'
import { ms, type BabyEvent, type EventType } from '../domain/types'
import { Avatar } from './common'
import { useNow, useSnapshot, useStore, useUi } from './context'
import { fmtDate, fmtDay, fmtDuration, fmtNum, fmtTime, summary, typeName } from './format'
import { hueStyle, TypeIcon } from './icons'

const FILTERS: { label: string; types: EventType[] | null }[] = [
  { label: 'All', types: null },
  { label: 'Feeds', types: ['breastfeed', 'bottle', 'solids'] },
  { label: 'Sleep', types: ['sleep'] },
  { label: 'Diapers', types: ['diaper'] },
  { label: 'Health', types: ['growth', 'medication', 'temperature', 'vaccination', 'checkup'] },
  { label: 'Pump', types: ['pump'] },
  { label: 'Notes', types: ['note'] },
]

export function EventRow({ e, now }: { e: BabyEvent; now: number }) {
  const store = useStore()
  const ui = useUi()
  const edited = store.getSnapshot().revisionsByEvent.get(e.id)?.some((r) => r.action === 'edited') ?? false
  return (
    <li className="event-row tap" onClick={() => ui.openDetail(e.id)}>
      <TypeIcon type={e.type} />
      <div className="grow">
        <div className="event-title">
          {typeName(e.type)}
          {e.isRunning && <span className="pill">{t('running')}</span>}
          {edited && <span className="tag">{t('edited')}</span>}
        </div>
        <div className="event-sub">{summary(e, now)}</div>
        {e.note && e.type !== 'note' && <div className="event-note">“{e.note}”</div>}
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
      {filter === 0 && <WeeklyCard now={now} />}
      {!groups.length && <div className="card empty"><CalendarX2 size={28} />{t('Nothing logged in this period.')}</div>}
      {groups.map(({ day, events }) => {
        const s = daySummary(day, visible, now)
        return (
          <section key={day} className="day">
            <div className="day-head">
              <h3 className="day-title">{fmtDay(day, now)}</h3>
              <div className="day-sub">
                {t('{n} feeds', { n: s.feedCount })} · {fmtNum(s.bottleMl)} ml · {fmtDuration(s.sleepMs)} {t('sleep')} · {t('{n} diapers', { n: s.diaperCount })}
              </div>
            </div>
            <ul className="list">{events.map((e) => <EventRow key={e.id} e={e} now={now} />)}</ul>
          </section>
        )
      })}
      {oldest < from && <button className="btn surface wide" onClick={() => setDays(days + 7)}>{t('Load older')}</button>}
    </div>
  )
}

const METRIC_NAMES: Record<MetricKey, string> = {
  nightSleep: 'Night sleep', daySleep: 'Day sleep', longestStretch: 'Longest night stretch', naps: 'Naps',
  feeds: 'Feeds', bottleMl: 'Bottle', breastfeedMin: 'Breastfeeding', diapers: 'Diapers',
}

function fmtMetric(m: Metric, v: number, short = false): string {
  if (short) {
    const mins = Math.round(v / 60_000)
    if (m.unit === 'duration') return `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')} h`
    return m.unit === 'ml' ? `${fmtNum(v)} ml` : m.unit === 'minutes' ? `${fmtNum(v)} ${t('min')}` : fmtNum(v, 1)
  }
  switch (m.unit) {
    case 'duration': return fmtDuration(v)
    case 'ml': return t('{n} ml per day', { n: fmtNum(v) })
    case 'minutes': return t('{n} min per day', { n: fmtNum(v) })
    case 'count': return t('{n} per day', { n: fmtNum(v, 1) })
  }
}

/** "Night sleep down 40 min vs last week". */
function WeeklyCard({ now }: { now: number }) {
  const snap = useSnapshot()
  const [open, setOpen] = useState(false)
  const report = weeklyReport(snap.events, now)
  const top = highlights(report).slice(0, 3)
  const comparable = report.metrics.filter((m) => m.delta != null)
  return (
    <section className="card stack weekly" style={hueStyle('growth')}>
      <div className="status-top">
        <span className="type-icon sm" style={hueStyle('growth')}><TrendingUp size={16} /></span>
        <span className="status-label">{t('This week vs last week')}</span>
      </div>
      {!comparable.length ? (
        <p className="muted small">{t('Log for a few more days to see how this week compares with the last.')}</p>
      ) : !top.length ? (
        <p className="small">{t('No big changes compared with last week.')}</p>
      ) : (
        <ul className="insights">
          {top.map((m) => {
            const Icon = m.delta! > 0 ? TrendingUp : TrendingDown
            const what = t(METRIC_NAMES[m.key]), delta = fmtMetric(m, Math.abs(m.delta!))
            return (
              <li key={m.key}>
                <Icon size={18} />
                <span>{m.delta! > 0 ? t('{metric} up {delta} vs last week', { metric: what, delta }) : t('{metric} down {delta} vs last week', { metric: what, delta })}</span>
              </li>
            )
          })}
        </ul>
      )}
      {comparable.length > 0 && (
        <button className="link small-link" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? t('Hide details') : t('All averages')}<ChevronDown size={16} style={{ transform: open ? 'rotate(180deg)' : undefined }} />
        </button>
      )}
      {open && (
        <table className="compare">
          <thead><tr><th /><th>{t('This week')}</th><th>{t('Last week')}</th></tr></thead>
          <tbody>
            {report.metrics.map((m) => (
              <tr key={m.key} className={m.notable ? 'notable' : ''}>
                <th>{t(METRIC_NAMES[m.key])}</th>
                <td>{m.thisWeek != null ? fmtMetric(m, m.thisWeek, true) : '–'}</td>
                <td>{m.lastWeek != null ? fmtMetric(m, m.lastWeek, true) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="hint flush">
        {t('Daily averages, {from} – {to}, compared with the 7 days before.', { from: fmtDate(report.thisWeek[0]), to: fmtDate(report.thisWeek[1]) })}
      </p>
    </section>
  )
}
