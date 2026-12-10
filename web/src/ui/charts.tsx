// Small SVG charts for the Trends tab: daily bars, the 24-hour sleep chart and the fever curve. Tapping a
// column, day or reading shows its values above the chart; every chart also has a table view. Series colours
// are the --c-* tokens in styles.css (validated for colour-blind separation in light and dark mode).

import { useState, type ReactNode } from 'react'
import { locale, t } from '../i18n'
import { FEVER_C, type Block, type FeverData } from '../domain/charts'
import { fmtDateTime, fmtNum, fmtTime } from './format'

const W = 340
/** Block fractions are of the local day; on the two DST days the times shown are off by up to an hour. */
const DAY = 86_400_000

export interface Series { key: string; label: string; color: string; values: number[] }

const shortDay = (ms: number) => new Date(ms).toLocaleDateString(locale, { weekday: 'short', day: 'numeric' })
const dayMonth = (ms: number) => new Date(ms).toLocaleDateString(locale, { day: 'numeric', month: 'numeric' })

/** 1, 2, 2.5, 5 × 10^k at or above `v` (pass values in the unit shown, so ticks are round). */
function niceMax(v: number): number {
  if (!(v > 0)) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v)!
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="legend">
      {items.map((i) => <span key={i.label}><i style={{ background: i.color }} />{i.label}</span>)}
    </div>
  )
}

function Detail({ children }: { children: ReactNode }) {
  return <div className="chart-detail" aria-live="polite">{children}</div>
}

function TableView({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <details className="chart-table">
      <summary>{t('Show as table')}</summary>
      <table className="compare">
        <thead><tr>{head.map((h, i) => (i ? <th key={h}>{h}</th> : <th key={h} />))}</tr></thead>
        <tbody>{rows.map((r, k) => <tr key={k}><th>{r[0]}</th>{r.slice(1).map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
      </table>
    </details>
  )
}

/** Bars per day; several series are stacked. `fmt` formats a value for the axis, the detail line and the table. */
export function DayBars({ days, series, fmt, title, logged }: {
  days: number[]; series: Series[]; fmt: (v: number) => string; title: string; logged: boolean[]
}) {
  const [sel, setSel] = useState<number | null>(null)
  const H = 168, PAD = { l: 38, r: 6, t: 8, b: 20 }
  const n = days.length
  const totals = days.map((_, i) => series.reduce((s, x) => s + x.values[i], 0))
  const max = niceMax(Math.max(...totals))
  const band = (W - PAD.l - PAD.r) / n
  const bw = Math.max(3, Math.min(16, band - 3))
  const x = (i: number) => PAD.l + i * band + (band - bw) / 2
  const y = (v: number) => H - PAD.b - (v / max) * (H - PAD.t - PAD.b)
  const every = n <= 7 ? 1 : n <= 14 ? 2 : 5
  const i = sel ?? n - 1
  return (
    <div className="stack">
      <Detail>
        <b>{shortDay(days[i])}</b>{' '}
        {logged[i] ? series.map((s) => `${series.length > 1 ? `${s.label} ` : ''}${fmt(s.values[i])}`).join(' · ') : t('nothing logged')}
      </Detail>
      <svg className="chart bars" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
        {[0, max / 2, max].map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className="grid" />
            <text x={PAD.l - 4} y={y(v) + 3} className="axis" textAnchor="end">{fmt(v)}</text>
          </g>
        ))}
        {days.map((d, k) => {
          let base = 0
          return (
            <g key={d} onClick={() => setSel(k)} className={k === i ? 'col on' : 'col'}>
              <rect x={PAD.l + k * band} y={PAD.t} width={band} height={H - PAD.t - PAD.b} className="hit" />
              {series.map((s) => {
                const v = s.values[k]
                if (!(v > 0)) return null
                const top = y(base + v), bottom = y(base)
                base += v
                // 2 px surface gap between stacked segments.
                const h = Math.max(1, bottom - top - (base > v ? 2 : 0))
                return <rect key={s.key} x={x(k)} y={top} width={bw} height={h} rx={Math.min(3, bw / 2)} style={{ fill: s.color }} />
              })}
              {(k % every === (n - 1) % every) && <text x={x(k) + bw / 2} y={H - 6} className="axis" textAnchor="middle">{n <= 7 ? shortDay(d) : dayMonth(d)}</text>}
            </g>
          )
        })}
      </svg>
      {series.length > 1 && <Legend items={series.map((s) => ({ label: s.label, color: s.color }))} />}
      <TableView head={[t('Day'), ...series.map((s) => s.label)]}
        rows={days.map((d, k) => [shortDay(d), ...series.map((s) => (logged[k] ? fmt(s.values[k]) : '–'))]).reverse()} />
    </div>
  )
}

/** One row per day (newest on top), midnight to midnight; sleep as blocks, feeds as dots. */
export function SleepChart({ days, blocks, feeds, title }: { days: number[]; blocks: Block[][]; feeds: number[][]; title: string }) {
  const [sel, setSel] = useState<number | null>(null)
  const ROW = 16, GAP = 6, PAD = { l: 44, r: 6, t: 4, b: 18 }
  const order = days.map((_, i) => i).reverse()
  const H = PAD.t + order.length * (ROW + GAP) + PAD.b
  const pw = W - PAD.l - PAD.r
  const x = (f: number) => PAD.l + f * pw
  const i = sel ?? days.length - 1
  const describe = (k: number) => blocks[k].length
    ? blocks[k].map((b) => `${fmtTime(days[k] + b.from * DAY)}–${b.running ? t('now') : fmtTime(days[k] + b.to * DAY)}`).join(', ')
    : t('no sleep logged')
  return (
    <div className="stack">
      <Detail><b>{shortDay(days[i])}</b> {describe(i)}</Detail>
      <svg className="chart sleep" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
        {[0, 6, 12, 18, 24].map((h) => (
          <g key={h}>
            <line x1={x(h / 24)} x2={x(h / 24)} y1={PAD.t} y2={H - PAD.b} className="grid" />
            <text x={x(h / 24)} y={H - 5} className="axis" textAnchor="middle">{String(h).padStart(2, '0')}</text>
          </g>
        ))}
        {order.map((k, row) => {
          const top = PAD.t + row * (ROW + GAP)
          return (
            <g key={days[k]} onClick={() => setSel(k)} className={k === i ? 'col on' : 'col'}>
              <rect x={0} y={top - GAP / 2} width={W} height={ROW + GAP} className="hit" />
              <text x={PAD.l - 6} y={top + ROW / 2 + 3} className="axis" textAnchor="end">{shortDay(days[k])}</text>
              <rect x={PAD.l} y={top} width={pw} height={ROW} rx={4} className="track" />
              {blocks[k].map((b, j) => (
                <rect key={j} x={x(b.from)} y={top} width={Math.max(1.5, (b.to - b.from) * pw)} height={ROW} rx={Math.min(4, ((b.to - b.from) * pw) / 2)}
                  style={{ fill: 'var(--c-night)' }} className={b.running ? 'running' : ''} />
              ))}
              {feeds[k].map((f, j) => <circle key={`f${j}`} cx={x(f)} cy={top + ROW / 2} r={3} className="feed-dot" />)}
            </g>
          )
        })}
      </svg>
      <Legend items={[{ label: t('Sleep'), color: 'var(--c-night)' }, { label: t('Feed'), color: 'var(--c-bottle)' }]} />
      <TableView head={[t('Day'), t('Sleep')]} rows={order.map((k) => [shortDay(days[k]), describe(k)])} />
    </div>
  )
}

/** Temperatures over the period with the fever line; medication doses as ticks along the bottom. */
export function FeverChart({ data, from, to, title }: { data: FeverData; from: number; to: number; title: string }) {
  const [sel, setSel] = useState<number | null>(null)
  const H = 190, PAD = { l: 34, r: 8, t: 10, b: 34 }
  const lo = Math.min(35.5, ...data.readings.map((r) => Math.floor(r.celsius))), hi = Math.max(40, ...data.readings.map((r) => Math.ceil(r.celsius)))
  const x = (at: number) => PAD.l + ((at - from) / (to - from)) * (W - PAD.l - PAD.r)
  const y = (c: number) => H - PAD.b - ((c - lo) / (hi - lo)) * (H - PAD.t - PAD.b)
  const ticks = Array.from({ length: Math.floor(hi - lo) + 1 }, (_, k) => Math.ceil(lo) + k).filter((c) => c <= hi)
  const r = sel != null ? data.readings[sel] : data.readings[data.readings.length - 1]
  const days = Math.round((to - from) / 86_400_000)
  const dayTicks = Array.from({ length: days }, (_, k) => from + k * 86_400_000).filter((_, k) => days <= 7 || k % Math.ceil(days / 7) === 0)
  return (
    <div className="stack">
      <Detail>
        {r ? <><b>{fmtDateTime(r.at)}</b> {fmtNum(r.celsius, 1)} °C{r.celsius >= FEVER_C ? ` · ${t('fever')}` : ''}</> : t('No temperatures in this period.')}
      </Detail>
      <svg className="chart fever" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
        {ticks.map((c) => (
          <g key={c}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(c)} y2={y(c)} className="grid" />
            <text x={PAD.l - 4} y={y(c) + 3} className="axis" textAnchor="end">{c}°</text>
          </g>
        ))}
        <line x1={PAD.l} x2={W - PAD.r} y1={y(FEVER_C)} y2={y(FEVER_C)} className="threshold" />
        <text x={W - PAD.r} y={y(FEVER_C) - 4} className="axis" textAnchor="end">{t('fever from {c} °C', { c: FEVER_C })}</text>
        {dayTicks.map((d) => <text key={d} x={x(d)} y={H - 20} className="axis" textAnchor="middle">{dayMonth(d)}</text>)}
        <line x1={PAD.l} x2={W - PAD.r} y1={H - 12} y2={H - 12} className="grid" />
        {data.doses.map((d) => <rect key={d.id} x={x(d.at) - 1.5} y={H - 17} width={3} height={10} rx={1.5} className="dose" />)}
        {data.readings.length > 1 && <polyline points={data.readings.map((p) => `${x(p.at)},${y(p.celsius)}`).join(' ')} className="series" />}
        {data.readings.map((p, k) => (
          <g key={p.id} onClick={() => setSel(k)}>
            <circle cx={x(p.at)} cy={y(p.celsius)} r={12} className="hit" />
            <circle cx={x(p.at)} cy={y(p.celsius)} r={k === (sel ?? data.readings.length - 1) ? 5.5 : 4} className={`dot ${p.celsius >= FEVER_C ? 'hot' : ''}`} />
          </g>
        ))}
      </svg>
      <Legend items={[{ label: t('Temperature'), color: 'var(--c-temp)' }, { label: t('Medication given'), color: 'var(--c-dose)' }]} />
      <TableView head={[t('Time'), t('Temperature')]} rows={data.readings.slice().reverse().map((p) => [fmtDateTime(p.at), `${fmtNum(p.celsius, 1)} °C`])} />
    </div>
  )
}
