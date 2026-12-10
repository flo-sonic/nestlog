import { useEffect, useState, type CSSProperties } from 'react'
import { CalendarPlus, Check, FileText, Plus } from 'lucide-react'
import { t } from '../i18n'
import { doseSchedule, examSchedule, type DoseStatus, type ExamStatus } from '../domain/checkups'
import { loadTables } from '../domain/growth'
import { buildReport } from '../domain/report'
import { ms } from '../domain/types'
import { SectionHead } from './common'
import { useNow, useSnapshot, useUi } from './context'
import { shareOrDownload } from './files'
import { fmtDate, optionName } from './format'
import { calendarLink, checkupCalendar } from './ics'
import { reportPdf } from './pdf'
import { EventRow } from './Timeline'

const DAY = 86_400_000

function ExamPill({ x, now }: { x: ExamStatus; now: number }) {
  switch (x.state) {
    case 'done': return <span className="pill ok"><Check size={13} strokeWidth={3} />{fmtDate(ms(x.record!.startedAt))}</span>
    case 'open': return <span className="pill warn">{t('Due now')}</span>
    case 'soon': return <span className="pill">{t('In {n} days', { n: Math.ceil((x.from - now) / DAY) })}</span>
    case 'missed': return <span className="pill muted">{t('Not recorded')}</span>
    default: return null
  }
}

const ageLabel = (d: DoseStatus) => (d.age.days ? t('{n} weeks', { n: d.age.days / 7 }) : t('{n} months', { n: d.age.months! }))

export function Checkups() {
  const snap = useSnapshot()
  const ui = useUi()
  const now = useNow(60_000)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { baby } = snap
  const visible = snap.events.filter((e) => !e.deletedAt)
  const exams = examSchedule(baby.birthDate, visible, now)
  const doses = doseSchedule(baby.birthDate, visible, now)
  const vaccinations = visible.filter((e) => e.type === 'vaccination')
  const groups = [...new Set(doses.map((d) => d.dueAt))].map((dueAt) => doses.filter((d) => d.dueAt === dueAt))
  const future = exams.filter((x) => x.state !== 'done' && x.state !== 'missed')
  const calendarKey = `${baby.id}|${baby.name}|${future.map((x) => `${x.exam}${x.from}`).join()}`
  const [calendarUrl, setCalendarUrl] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setCalendarUrl(null)
    if (future.length) calendarLink(checkupCalendar(baby, future)).then((url) => { if (live) setCalendarUrl(url) }, () => {})
    return () => { live = false }
  }, [calendarKey]) // the key captures everything the calendar depends on

  const pdf = async () => {
    setBusy(true); setError(null)
    try {
      const tables = await loadTables().catch(() => null)
      const blob = await reportPdf(buildReport(baby, visible, Date.now(), tables), baby, snap.members)
      const d = new Date()
      await shareOrDownload(`baby-log-${baby.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${d.toISOString().slice(0, 10)}.pdf`, blob)
    } catch (err) {
      setError((err as Error).message)
    }
    setBusy(false)
  }

  return (
    <div className="screen">
      <section className="card stack">
        <div className="detail-head">
          <span className="type-icon lg" style={{ '--h': 245 } as CSSProperties}><FileText size={24} /></span>
          <div className="grow">
            <div className="detail-title">{t('Report for the paediatrician')}</div>
            <div className="muted small">{t('One page with the last 14 days of sleep, feeds, growth and medication. Bring it to the U check-up.')}</div>
          </div>
        </div>
        <button className="btn primary wide" disabled={busy} onClick={pdf}><FileText size={18} />{busy ? t('Creating…') : t('Create PDF')}</button>
        {error && <p className="error-box">{error}</p>}
      </section>

      <section>
        <SectionHead title={t('Check-ups (Gelbes Heft)')}>
          {future.length > 0 && (calendarUrl ? (
            <a className="link small-link" href={calendarUrl}><CalendarPlus size={16} />{t('Add to calendar')}</a>
          ) : (
            <button className="link small-link" onClick={() => shareOrDownload('baby-log-check-ups.ics', checkupCalendar(baby, future))}>
              <CalendarPlus size={16} />{t('Add to calendar')}
            </button>
          ))}
        </SectionHead>
        <ul className="list">
          {exams.map((x) => (
            <li key={x.exam} className="event-row tap" onClick={() =>
              x.record ? ui.openDetail(x.record.id) : ui.openForm('checkup', undefined, { type: 'checkup', startedAt: Date.now(), payload: { exam: x.exam } })}>
              <span className={`type-icon exam ${x.state}`} style={{ '--h': 58 } as CSSProperties}>{x.exam}</span>
              <div className="grow">
                <div className="event-title">{x.exam}</div>
                <div className="event-sub">{x.exam === 'U1' ? fmtDate(x.from) : t('{from} – {to}', { from: fmtDate(x.from), to: fmtDate(x.to - DAY) })}</div>
              </div>
              <ExamPill x={x} now={now} />
            </li>
          ))}
        </ul>
      </section>

      <section>
        <SectionHead title={t('Vaccinations')} />
        <div className="stack">
          <button className="btn surface wide" onClick={() => ui.openForm('vaccination')}><Plus size={18} />{t('Record vaccination')}</button>
          {vaccinations.length > 0 && <ul className="list">{vaccinations.map((e) => <EventRow key={e.id} e={e} now={now} />)}</ul>}
        </div>
      </section>

      <section>
        <SectionHead title={t('Vaccination schedule (STIKO)')} />
        <div className="stack">
          {groups.map((g) => (
            <div key={g[0].dueAt} className="day">
              <div className="day-head">
                <h3 className="day-title small-title">{ageLabel(g[0])}</h3>
                <div className="day-sub">{t('from {date}', { date: fmtDate(g[0].dueAt) })}</div>
              </div>
              <ul className="list plain">
                {g.map((d) => (
                  <li key={`${d.vaccine}${d.dose}`} className={`event-row ${d.state === 'done' ? '' : 'tap'}`} onClick={() => d.state !== 'done' &&
                    ui.openForm('vaccination', undefined, { type: 'vaccination', startedAt: Date.now(), payload: { vaccine: d.vaccine, dose: d.dose, product: '', batch: '' } })}>
                    <div className="grow">
                      <div className="event-title">{optionName(d.vaccine)}</div>
                      <div className="event-sub">{t('dose {n}', { n: d.dose })}{d.optional ? ` · ${t('only with some vaccines')}` : ''}</div>
                    </div>
                    {d.state === 'done' ? <span className="pill ok"><Check size={13} strokeWidth={3} />{t('Given')}</span>
                      : d.state === 'due' && !d.optional ? <span className="pill warn">{t('Due')}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="hint">{t('Based on the STIKO vaccination calendar. Your paediatrician decides the actual plan. Record each vaccination here as well as in the yellow vaccination record.')}</p>
        </div>
      </section>
    </div>
  )
}
