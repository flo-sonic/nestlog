import { useEffect, useState, type CSSProperties } from 'react'
import { Activity, CalendarPlus, Check, FileText, Plus } from 'lucide-react'
import { t } from '../i18n'
import { doseSchedule, examSchedule, type DoseStatus, type ExamStatus } from '../domain/checkups'
import { loadTables } from '../domain/growth'
import { buildReport, MAX_REPORT_DAYS, REPORT_PERIODS } from '../domain/report'
import { addDays, startOfDay } from '../domain/rules'
import { ms } from '../domain/types'
import { DateInput, Field, SectionHead, Segmented } from './common'
import { Foods } from './Foods'
import { MedicationManager } from './Medications'
import { useNow, useSnapshot, useUi } from './context'
import { shareOrDownload } from './files'
import { fmtDate, optionName, toInput } from './format'
import { calendarLink, checkupCalendar } from './ics'
import { reportPdf } from './pdf'
import { EventRow } from './Timeline'

const DAY = 86_400_000
const SYMPTOM_DAYS = 14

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
  const symptoms = visible.filter((e) => e.type === 'symptom' && ms(e.startedAt) >= now - SYMPTOM_DAYS * DAY)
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

  // Report period: the last 7 / 14 / 30 complete days, or any range up to MAX_REPORT_DAYS.
  const yesterday = addDays(startOfDay(now), -1)
  const [period, setPeriod] = useState<string>('14')
  const [range, setRange] = useState({ from: toInput(addDays(yesterday, -13)).slice(0, 10), to: toInput(yesterday).slice(0, 10) })
  const day = (v: string) => { const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d).getTime() }
  const custom = period === 'custom'
  const rangeDays = custom && range.from && range.to ? Math.round((day(range.to) - day(range.from)) / DAY) + 1 : Number(period)
  const rangeOk = !custom || (rangeDays >= 1 && rangeDays <= MAX_REPORT_DAYS && day(range.to) <= startOfDay(now))

  const pdf = async () => {
    setBusy(true); setError(null)
    try {
      const tables = await loadTables().catch(() => null)
      const report = buildReport(baby, visible, Date.now(), tables, rangeDays, custom ? day(range.to) : yesterday)
      const blob = await reportPdf(report, baby, snap.members)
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
            <div className="muted small">{t('Sleep, feeds, growth, temperatures, symptoms, medication and vaccinations for the period you choose, plus milestones and teeth. Bring it to the U check-up.')}</div>
          </div>
        </div>
        <Segmented options={[...REPORT_PERIODS.map(String), 'custom']} value={period} onChange={setPeriod}
          label={(p) => (p === 'custom' ? t('Dates') : t('{n} days', { n: p }))} />
        {custom && (
          <div className="fields-2">
            <Field label={t('From')}><DateInput type="date" value={range.from} max={range.to} onChange={(v) => setRange({ ...range, from: v })} /></Field>
            <Field label={t('To')}><DateInput type="date" value={range.to} min={range.from} max={toInput(now).slice(0, 10)} onChange={(v) => setRange({ ...range, to: v })} /></Field>
          </div>
        )}
        {!rangeOk && <p className="error-box">{t('Choose up to {n} days, ending today at the latest.', { n: MAX_REPORT_DAYS })}</p>}
        <button className="btn primary wide" disabled={busy || !rangeOk} onClick={pdf}><FileText size={18} />{busy ? t('Creating…') : t('Create PDF')}</button>
        {error && <p className="error-box">{error}</p>}
      </section>

      <MedicationManager />

      <section>
        <SectionHead title={t('Symptoms, last {n} days', { n: SYMPTOM_DAYS })}>
          <button className="link small-link" onClick={() => ui.openForm('symptom')}><Plus size={16} />{t('Log')}</button>
        </SectionHead>
        {symptoms.length
          ? <ul className="list">{symptoms.map((e) => <EventRow key={e.id} e={e} now={now} withDate />)}</ul>
          : <div className="card empty"><Activity size={26} />{t('No symptoms logged.')}</div>}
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

      <Foods />
    </div>
  )
}
