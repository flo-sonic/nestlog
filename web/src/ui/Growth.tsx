import { useEffect, useState } from 'react'
import { Plus, Ruler } from 'lucide-react'
import { t } from '../i18n'
import { ageDays, CHART_PERCENTILES, displayPercentile, loadTables, measureValue, MEASURES, percentile, valueAtZ, type LmsTable, type Measure } from '../domain/growth'
import { readGrowth } from '../domain/payloads'
import { ms } from '../domain/types'
import { Segmented } from './common'
import { useSnapshot, useUi } from './context'
import { fmtDateTime, fmtNum } from './format'

const MEASURE_NAMES: Record<Measure, string> = { weight: 'Weight', length: 'Length', head: 'Head' }
const UNIT: Record<Measure, string> = { weight: 'kg', length: 'cm', head: 'cm' }

function pctText(p: number | null): string {
  if (p == null) return ''
  const d = displayPercentile(p)
  if (d.kind === 'below') return t('below P{v}', { v: fmtNum(d.value, 1) })
  if (d.kind === 'above') return t('above P{v}', { v: fmtNum(d.value, 1) })
  return `P${fmtNum(d.value, d.value < 1 || d.value > 99 ? 1 : 0)}`
}

export function Growth() {
  const snap = useSnapshot()
  const ui = useUi()
  const [measure, setMeasure] = useState<Measure>('weight')
  const [tables, setTables] = useState<Record<Measure, LmsTable> | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => { loadTables().then(setTables, () => setFailed(true)) }, [])

  const { birthDate, sex } = snap.baby
  const points = snap.events
    .filter((e) => !e.deletedAt && e.type === 'growth')
    .map((e) => ({ e, day: ageDays(birthDate, ms(e.startedAt)), value: measureValue(readGrowth(e.payload), measure) }))
    .filter((p): p is typeof p & { value: number } => p.value != null)
    .sort((a, b) => a.day - b.day)

  // Chart -------------------------------------------------------------------------------------
  const W = 340, H = 240, PAD = { l: 30, r: 22, t: 8, b: 22 }
  let chart = null
  if (tables) {
    const table = tables[measure][sex]
    const today = ageDays(birthDate, Date.now())
    const maxDay = Math.min(table.length - 1, Math.max(90, today + 30, ...points.map((p) => p.day + 14)))
    const step = Math.max(1, Math.round(maxDay / 80))
    const days: number[] = []
    for (let d = 0; d <= maxDay; d += step) days.push(d)
    if (days[days.length - 1] !== maxDay) days.push(maxDay)
    const curves = CHART_PERCENTILES.map(([p, z]) => ({ p, values: days.map((d) => valueAtZ(z, table[d])) }))
    const all = [...curves.flatMap((c) => c.values), ...points.map((p) => p.value)]
    const yMin = Math.floor(Math.min(...all)), yMax = Math.ceil(Math.max(...all))
    const x = (d: number) => PAD.l + (d / maxDay) * (W - PAD.l - PAD.r)
    const y = (v: number) => H - PAD.b - ((v - yMin) / (yMax - yMin)) * (H - PAD.t - PAD.b)
    const path = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(days[i]).toFixed(1)},${y(v).toFixed(1)}`).join('')
    const p15 = curves[1].values, p85 = curves[3].values
    const band = path(p85) + days.slice().reverse().map((d, i) => `L${x(d).toFixed(1)},${y(p15[p15.length - 1 - i]).toFixed(1)}`).join('') + 'Z'
    const yTicks = Array.from({ length: 5 }, (_, i) => yMin + ((yMax - yMin) * i) / 4)
    const monthTicks = Array.from({ length: Math.floor(maxDay / 30.4375) + 1 }, (_, m) => m).filter((m) => maxDay < 400 || m % 3 === 0)
    chart = (
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('Growth chart')}>
        {yTicks.map((v) => <line key={v} x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className="grid" />)}
        <path d={band} className="band" />
        {curves.map((c) => (
          <g key={c.p}>
            <path d={path(c.values)} className={c.p === 50 ? 'curve median' : 'curve'} />
            <text x={W - PAD.r + 3} y={y(c.values[c.values.length - 1]) + 3} className="curve-label">P{c.p}</text>
          </g>
        ))}
        {yTicks.map((v) => (
          <text key={v} x={PAD.l - 4} y={y(v) + 3} className="axis" textAnchor="end">{fmtNum(v, measure === 'weight' ? 1 : 0)}</text>
        ))}
        {monthTicks.map((m) => (
          <text key={m} x={x(m * 30.4375)} y={H - 6} className="axis" textAnchor="middle">{m}</text>
        ))}
        <polyline points={points.map((p) => `${x(p.day)},${y(p.value)}`).join(' ')} className="series" />
        {points.map((p) => <circle key={p.e.id} cx={x(p.day)} cy={y(p.value)} r={4} className="dot" />)}
      </svg>
    )
  }

  return (
    <div className="screen">
      <Segmented options={MEASURES} value={measure} onChange={setMeasure} label={(m) => t(MEASURE_NAMES[m])} />
      <div className="card stack">
        {chart ?? <p className="muted">{failed ? t('Could not load the WHO tables.') : t('Loading…')}</p>}
        <p className="muted small">
          {t('WHO Child Growth Standards ({sex}). Shaded: P15–P85. X axis: age in months, Y axis: {unit}.', {
            sex: sex === 'female' ? t('girls') : t('boys'), unit: UNIT[measure],
          })}
        </p>
      </div>
      <button className="btn big primary wide" onClick={() => ui.openForm('growth')}><Plus size={20} />{t('Add measurement')}</button>
      {points.length > 0 ? (
        <ul className="list plain">
          {points.slice().reverse().map((p) => {
            const pct = tables ? pctText(percentile(p.value, measure, sex, p.day, tables)) : ''
            return (
            <li key={p.e.id} className="event-row tap" onClick={() => ui.openDetail(p.e.id)}>
              <div className="grow">
                <div className="event-title">{fmtNum(p.value, measure === 'weight' ? 3 : 1)} {UNIT[measure]}</div>
                <div className="event-sub">{fmtDateTime(ms(p.e.startedAt))} · {t('day {n}', { n: p.day })}</div>
              </div>
              {pct && <span className="pill">{pct}</span>}
            </li>
            )
          })}
        </ul>
      ) : (
        <div className="card empty"><Ruler size={28} />{t('No measurements yet.')}</div>
      )}
      <p className="hint">{t('Percentiles are for information only and do not replace a check-up by your paediatrician.')}</p>
    </div>
  )
}
