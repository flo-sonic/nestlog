import { useState } from 'react'
import { CalendarDays, CalendarX2, Check, ChevronDown, ListChecks, Search, Trash2, TrendingDown, TrendingUp, X } from 'lucide-react'
import { t } from '../i18n'
import { restore, softDelete, type Mutation } from '../domain/mutations'
import { highlights, weeklyReport, type Metric, type MetricKey } from '../domain/insights'
import { addDays, daySummary, normalize, startOfDay } from '../domain/rules'
import { ms, type BabyEvent, type EventType } from '../domain/types'
import { Avatar } from './common'
import type { Store } from '../data/store'
import { useNow, useSnapshot, useStore, useUi, type Ui } from './context'
import { fmtDate, fmtDateTime, fmtDay, fmtDuration, fmtNum, fmtTime, summary, toInput, typeName } from './format'
import { hueStyle, TypeIcon } from './icons'

const FILTERS: { label: string; types: EventType[] | null }[] = [
  { label: 'All', types: null },
  { label: 'Feeds', types: ['breastfeed', 'bottle', 'solids'] },
  { label: 'Sleep', types: ['sleep'] },
  { label: 'Diapers', types: ['diaper'] },
  { label: 'Health', types: ['growth', 'medication', 'temperature', 'symptom', 'vaccination', 'checkup'] },
  { label: 'Medication', types: ['medication'] },
  { label: 'Milestones', types: ['milestone', 'tooth'] },
  { label: 'Pump', types: ['pump'] },
  { label: 'Notes', types: ['note'] },
]

/**
 * `selected` is set while picking entries to delete: a tap then toggles the entry instead of opening it. `withDate`
 * shows the date as well as the time, for lists that aren't grouped by day.
 */
export function EventRow({ e, now, selected, onToggle, withDate }: { e: BabyEvent; now: number; selected?: boolean; onToggle?: () => void; withDate?: boolean }) {
  const store = useStore()
  const ui = useUi()
  const edited = store.getSnapshot().revisionsByEvent.get(e.id)?.some((r) => r.action === 'edited') ?? false
  const picking = selected != null
  return (
    <li className={`event-row tap ${selected ? 'selected' : ''}`} onClick={() => (picking ? onToggle?.() : ui.openDetail(e.id))}
      role={picking ? 'checkbox' : undefined} aria-checked={picking ? selected : undefined}>
      {picking && <span className={`select-box ${selected ? 'on' : ''}`}>{selected && <Check size={15} strokeWidth={3} />}</span>}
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
        <span>{withDate ? fmtDateTime(ms(e.startedAt)) : fmtTime(ms(e.startedAt))}</span>
        <Avatar member={store.member(e.createdBy)} />
      </div>
    </li>
  )
}

/** Text a search matches: type, the summary line (amounts, foods, medication…), the note and who logged it. */
function searchText(e: BabyEvent, author: string | undefined): string {
  return normalize([typeName(e.type), summary(e), e.note ?? '', author ?? ''].join(' '))
}

const SEARCH_LIMIT = 300

/** Soft-deletes several entries in one go, with one undo for all of them. */
function deleteMany(store: Store, ui: Ui, events: BabyEvent[]) {
  const gone = events.map((e) => softDelete(e, store.ctx())).filter((m): m is Mutation => m != null)
  store.apply({ events: gone.flatMap((m) => m.events), revisions: gone.flatMap((m) => m.revisions) })
  ui.toast(t(events.length === 1 ? '{n} entry deleted' : '{n} entries deleted', { n: events.length }), () => {
    const back = events.map((e) => store.event(e.id)).map((e) => (e ? restore(e, store.ctx()) : null)).filter((m): m is Mutation => m != null)
    store.apply({ events: back.flatMap((m) => m.events), revisions: back.flatMap((m) => m.revisions) })
  })
}

export function Timeline() {
  const snap = useSnapshot()
  const store = useStore()
  const ui = useUi()
  const now = useNow(30_000)
  /** Entries picked for deletion; null when not picking. */
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const [filter, setFilter] = useState(0)
  const [days, setDays] = useState(7)
  const [query, setQuery] = useState('')
  /** Last day shown (local midnight); today unless the user jumped to a date. */
  const [until, setUntil] = useState<number | null>(null)
  const types = FILTERS[filter].types
  const visible = snap.events.filter((e) => !e.deletedAt)
  const words = normalize(query).split(/\s+/).filter(Boolean)
  const searching = words.length > 0
  const shown = visible.filter((e) => (!types || types.includes(e.type)) &&
    (!searching || ((text) => words.every((w) => text.includes(w)))(searchText(e, store.member(e.createdBy)?.displayName))))
  const oldest = visible.length ? ms(visible[visible.length - 1].startedAt) : now
  const last = until ?? startOfDay(now)
  const from = addDays(last, -(days - 1))

  const groups: { day: number; events: BabyEvent[] }[] = []
  if (searching) {
    // All matches, newest first, grouped by day.
    for (const e of shown.slice(0, SEARCH_LIMIT)) {
      const day = startOfDay(ms(e.startedAt))
      const g = groups[groups.length - 1]
      if (g?.day === day) g.events.push(e)
      else groups.push({ day, events: [e] })
    }
  } else {
    for (let day = last; day >= from; day = addDays(day, -1)) {
      const next = addDays(day, 1)
      const events = shown.filter((e) => ms(e.startedAt) >= day && ms(e.startedAt) < next)
      if (events.length) groups.push({ day, events })
    }
  }

  // Only what is on screen counts, so a filter or search change never deletes hidden entries.
  const onScreen = groups.flatMap((g) => g.events)
  const picked = selected ? onScreen.filter((e) => selected.has(e.id)) : []
  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(selected)
    for (const id of ids) { if (on) next.add(id); else next.delete(id) }
    setSelected(next)
  }
  const removePicked = async () => {
    const n = picked.length
    if (!(await ui.confirm({
      title: t(n === 1 ? 'Delete {n} entry?' : 'Delete {n} entries?', { n }),
      message: t('You can restore them later from Settings → Recently deleted.'), ok: t('Delete'), danger: true,
    }))) return
    deleteMany(store, ui, picked)
    setSelected(null)
  }

  const jump = (value: string) => {
    if (!value) { setUntil(null); return }
    const [y, m, d] = value.split('-').map(Number)
    const day = new Date(y, m - 1, d).getTime()
    setUntil(day >= startOfDay(now) ? null : day)
    setDays(7)
    setQuery('')
  }

  return (
    <div className={`screen ${selected ? 'picking' : ''}`}>
      <div className="timeline-tools">
        <label className="search">
          <Search size={17} />
          <input className="bare" type="search" value={query} placeholder={t('Search')} aria-label={t('Search')}
            onChange={(e) => setQuery(e.target.value)} enterKeyHint="search" autoComplete="off" />
          {query && <button type="button" className="icon-btn" aria-label={t('Clear search')} onClick={() => setQuery('')}><X size={15} /></button>}
        </label>
        <label className="date-jump">
          <CalendarDays size={17} />
          <span>{until ? fmtDate(until) : t('Date')}</span>
          <input type="date" aria-label={t('Go to date')} value={until ? toInput(until).slice(0, 10) : ''}
            max={toInput(now).slice(0, 10)} onChange={(e) => jump(e.target.value)} />
        </label>
        <button type="button" className={`tool-btn ${selected ? 'on' : ''}`} aria-pressed={selected != null}
          aria-label={t('Select entries')} title={t('Select entries')} onClick={() => setSelected(selected ? null : new Set())}>
          <ListChecks size={19} />
        </button>
      </div>
      <div className="chips scroll">
        {FILTERS.map((f, i) => (
          <button key={f.label} className={`chip ${i === filter ? 'on' : ''}`} onClick={() => setFilter(i)}>{t(f.label)}</button>
        ))}
      </div>
      {until != null && !searching && (
        <div className="row-between">
          <span className="muted small">{t('Up to {date}', { date: fmtDate(until) })}</span>
          <button className="link small-link" onClick={() => { setUntil(null); setDays(7) }}>{t('Back to today')}</button>
        </div>
      )}
      {searching && (
        <p className="muted small">{shown.length > SEARCH_LIMIT
          ? t('Showing the newest {n} of {total} matches.', { n: SEARCH_LIMIT, total: shown.length })
          : t('{n} matches', { n: shown.length })}</p>
      )}
      {filter === 0 && !searching && until == null && <WeeklyCard now={now} />}
      {!groups.length && <div className="card empty"><CalendarX2 size={28} />{searching ? t('No matches.') : t('Nothing logged in this period.')}</div>}
      {groups.map(({ day, events }) => {
        const s = daySummary(day, visible, now)
        const allOn = !!selected && events.every((e) => selected.has(e.id))
        return (
          <section key={day} className="day">
            <div className="day-head">
              <div className="row-between">
                <h3 className="day-title">{fmtDay(day, now)}</h3>
                {selected && (
                  <button className="link small-link" onClick={() => toggle(events.map((e) => e.id), !allOn)}>
                    {allOn ? t('Deselect day') : t('Select day')}
                  </button>
                )}
              </div>
              <div className="day-sub">
                {t(s.feedCount === 1 ? '{n} feed' : '{n} feeds', { n: s.feedCount })}{s.bottleMl > 0 && <> · {fmtNum(s.bottleMl)} ml</>} · {fmtDuration(s.sleepMs)} {t('sleep')} · {t(s.diaperCount === 1 ? '{n} diaper' : '{n} diapers', { n: s.diaperCount })}
              </div>
            </div>
            <ul className={`list ${selected ? 'picking' : ''}`}>{events.map((e) => (
              <EventRow key={e.id} e={e} now={now} selected={selected ? selected.has(e.id) : undefined}
                onToggle={() => toggle([e.id], !selected!.has(e.id))} />
            ))}</ul>
          </section>
        )
      })}
      {!searching && oldest < from && <button className="btn surface wide" onClick={() => setDays(days + 7)}>{t('Load older')}</button>}
      {selected && (
        <div className="select-bar" role="toolbar" aria-label={t('Selection')}>
          <button className="btn sm ghost" onClick={() => setSelected(null)}>{t('Cancel')}</button>
          <span className="grow">{t('{n} selected', { n: picked.length })}</span>
          <button className="btn sm danger" disabled={!picked.length} onClick={removePicked}><Trash2 size={16} />{t('Delete')}</button>
        </div>
      )}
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
