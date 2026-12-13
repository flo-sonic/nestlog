// Trends tab: sleep across days, feeds, diapers and fever over 7 / 14 / 30 days, plus the growth charts, milestones and teeth.

import { useState } from 'react'
import { t } from '../i18n'
import { dailyTotals, feedMarks, feverData, sleepBlocks } from '../domain/charts'
import { addDays, startOfDay } from '../domain/rules'
import { useNow, useSnapshot } from './context'
import { DayBars, FeverChart, SleepChart } from './charts'
import { Segmented } from './common'
import { Development } from './Development'
import { fmtDuration, fmtNum } from './format'
import { Growth } from './Growth'

type View = 'sleep' | 'feeds' | 'diapers' | 'fever' | 'growth' | 'milestones'
const VIEWS: View[] = ['sleep', 'feeds', 'diapers', 'fever', 'growth', 'milestones']
const VIEW_NAMES: Record<View, string> = { sleep: 'Sleep', feeds: 'Feeds', diapers: 'Diapers', fever: 'Fever', growth: 'Growth', milestones: 'Milestones' }
const PERIODS = [7, 14, 30] as const
type Period = `${(typeof PERIODS)[number]}`

const HOUR = 3_600_000
/** 11:20 (hours:minutes) for the sleep axis and table. */
const hm = (v: number) => {
  const m = Math.round(v / 60_000)
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div><b>{value}</b><span>{label}</span></div>
}

export function Trends() {
  const snap = useSnapshot()
  const now = useNow(60_000)
  const [view, setView] = useState<View>('sleep')
  const [period, setPeriod] = useState<Period>('7')
  const n = Number(period)
  const today = startOfDay(now)
  // Sleep and fever include today (it's still going); totals per day end with yesterday, a complete day.
  const withToday = view === 'sleep' || view === 'fever'
  const last = withToday ? today : addDays(today, -1)
  const from = addDays(last, -(n - 1))
  const days = Array.from({ length: n }, (_, i) => addDays(from, i))
  const totals = dailyTotals(snap.events, from, n, now)
  const logged = totals.filter((d) => d.logged)
  const avg = (f: (d: (typeof totals)[number]) => number) => (logged.length ? logged.reduce((s, d) => s + f(d), 0) / logged.length : 0)
  const flags = totals.map((d) => d.logged)

  return (
    <div className="screen">
      <div className="chips scroll">
        {VIEWS.map((v) => <button key={v} className={`chip ${v === view ? 'on' : ''}`} onClick={() => setView(v)}>{t(VIEW_NAMES[v])}</button>)}
      </div>

      {view === 'growth' ? <Growth /> : view === 'milestones' ? <Development /> : (
        <>
          <Segmented<Period> options={PERIODS.map(String) as Period[]} value={period} onChange={setPeriod} label={(p) => t('{n} days', { n: p })} />

          {view === 'sleep' && (
            <>
              <section className="card stack">
                <h3 className="chart-title">{t('When the baby slept')}</h3>
                <SleepChart days={days} title={t('When the baby slept')}
                  blocks={days.map((d) => sleepBlocks(snap.events, d, now))} feeds={days.map((d) => feedMarks(snap.events, d))} />
              </section>
              <section className="card stack">
                <h3 className="chart-title">{t('Sleep per day')}</h3>
                <div className="totals chart-stats">
                  <Stat label={t('night')} value={fmtDuration(avg((d) => d.nightMs))} />
                  <Stat label={t('day')} value={fmtDuration(avg((d) => d.dayMs))} />
                  <Stat label={t('naps')} value={fmtNum(avg((d) => d.naps), 1)} />
                  <Stat label={t('longest')} value={fmtDuration(avg((d) => d.longestNightMs))} />
                </div>
                <DayBars days={days} logged={flags} fmt={(h) => hm(h * HOUR)} title={t('Sleep per day')} series={[
                  { key: 'night', label: t('Night'), color: 'var(--c-night)', values: totals.map((d) => d.nightMs / HOUR) },
                  { key: 'day', label: t('Day'), color: 'var(--c-day)', values: totals.map((d) => d.dayMs / HOUR) },
                ]} />
                <p className="hint flush">{t('Averages of days with entries. Night = 19:00–07:00, counted on the evening it starts.')}</p>
              </section>
            </>
          )}

          {view === 'feeds' && (
            <>
              <section className="card stack">
                <h3 className="chart-title">{t('Feeds per day')}</h3>
                <div className="totals chart-stats">
                  <Stat label={t('feeds')} value={fmtNum(avg((d) => d.feeds), 1)} />
                  <Stat label={t('breastfeeds')} value={fmtNum(avg((d) => d.breastfeeds), 1)} />
                  <Stat label={t('bottles')} value={fmtNum(avg((d) => d.bottles), 1)} />
                  <Stat label={t('solids')} value={fmtNum(avg((d) => d.solids), 1)} />
                </div>
                <DayBars days={days} logged={flags} fmt={(v) => fmtNum(v)} title={t('Feeds per day')} series={[
                  { key: 'breast', label: t('Breastfeed'), color: 'var(--c-breast)', values: totals.map((d) => d.breastfeeds) },
                  { key: 'bottle', label: t('Bottle'), color: 'var(--c-bottle)', values: totals.map((d) => d.bottles) },
                ]} />
              </section>
              <section className="card stack">
                <h3 className="chart-title">{t('Bottle ml per day')}</h3>
                <div className="totals chart-stats"><Stat label={t('ml per day')} value={fmtNum(avg((d) => d.bottleMl))} /></div>
                <DayBars days={days} logged={flags} fmt={(v) => fmtNum(v)} title={t('Bottle ml per day')} series={[
                  { key: 'ml', label: t('Bottle'), color: 'var(--c-bottle)', values: totals.map((d) => d.bottleMl) },
                ]} />
              </section>
              <section className="card stack">
                <h3 className="chart-title">{t('Breastfeeding minutes per day')}</h3>
                <div className="totals chart-stats"><Stat label={t('min per day')} value={fmtNum(avg((d) => d.breastfeedMs) / 60_000)} /></div>
                <DayBars days={days} logged={flags} fmt={(v) => fmtNum(v)} title={t('Breastfeeding minutes per day')} series={[
                  { key: 'min', label: t('Breastfeed'), color: 'var(--c-breast)', values: totals.map((d) => d.breastfeedMs / 60_000) },
                ]} />
              </section>
              <p className="hint">{t('Averages of days with entries; today is left out until it is over.')}</p>
            </>
          )}

          {view === 'diapers' && (
            <section className="card stack">
              <h3 className="chart-title">{t('Diapers per day')}</h3>
              <div className="totals chart-stats">
                <Stat label={t('diapers')} value={fmtNum(avg((d) => d.diapers), 1)} />
                <Stat label={t('wet')} value={fmtNum(avg((d) => d.wet), 1)} />
                <Stat label={t('dirty')} value={fmtNum(avg((d) => d.dirty), 1)} />
              </div>
              <DayBars days={days} logged={flags} fmt={(v) => fmtNum(v)} title={t('Diapers per day')} series={[
                { key: 'wet', label: t('Wet'), color: 'var(--c-wet)', values: totals.map((d) => d.wet) },
                { key: 'dirty', label: t('Dirty'), color: 'var(--c-dirty)', values: totals.map((d) => d.dirty) },
              ]} />
              <p className="hint flush">{t('A mixed diaper counts as wet and dirty. Today is left out until it is over.')}</p>
            </section>
          )}

          {view === 'fever' && (() => {
            const end = addDays(today, 1), data = feverData(snap.events, from, end)
            return (
              <section className="card stack">
                <h3 className="chart-title">{t('Temperature and medication')}</h3>
                <div className="totals chart-stats">
                  <Stat label={t('readings')} value={String(data.readings.length)} />
                  <Stat label={t('highest')} value={data.max != null ? `${fmtNum(data.max, 1)} °C` : '–'} />
                  <Stat label={t('doses')} value={String(data.doses.length)} />
                </div>
                <FeverChart data={data} from={from} to={end} title={t('Temperature and medication')} />
                <p className="hint flush">{t('Fever from 38 °C (rectal). Show this to your paediatrician together with the doses given.')}</p>
              </section>
            )
          })()}
        </>
      )}
    </div>
  )
}
