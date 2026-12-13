// Draws the paediatrician report (A4; one page for 14 days, more for longer periods) from domain/report.ts. jsPDF is loaded on demand so it
// doesn't weigh on app start-up.

import { locale, t } from '../i18n'
import { displayPercentile, type Measure } from '../domain/growth'
import type { Report } from '../domain/report'
import type { Baby, Member } from '../domain/types'
import { fmtAge, fmtDate, fmtNum, fmtTime, optionName } from './format'

const MARGIN = 16, WIDTH = 210 - 2 * MARGIN, BOTTOM = 297 - 18
const INK: [number, number, number] = [24, 24, 30], MUTED: [number, number, number] = [110, 110, 120], ACCENT: [number, number, number] = [91, 91, 214]

/** 10:40 */
const hm = (ms: number) => {
  const m = Math.round(ms / 60_000)
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}
const one = (n: number) => fmtNum(n, 1)
const pct = (p: number | null) => {
  if (p == null) return ''
  const d = displayPercentile(p)
  return d.kind === 'below' ? ` (<P${fmtNum(d.value, 1)})` : d.kind === 'above' ? ` (>P${fmtNum(d.value, 1)})` : ` (P${fmtNum(d.value, 0)})`
}
const weekday = (ms: number) => new Date(ms).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'numeric' })
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

export async function reportPdf(r: Report, baby: Baby, members: Member[], now = Date.now()): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  let y = MARGIN + 4

  const text = (s: string, x: number, size: number, opts: { bold?: boolean; color?: [number, number, number]; align?: 'left' | 'right' | 'center' } = {}) => {
    doc.setFont('helvetica', opts.bold ? 'bold' : 'normal')
    doc.setFontSize(size)
    doc.setTextColor(...(opts.color ?? INK))
    doc.text(s, x, y, { align: opts.align ?? 'left' })
  }
  /** Starts a new page when the next `h` mm don't fit. */
  const ensure = (h: number) => {
    if (y + h <= BOTTOM) return
    doc.addPage()
    y = MARGIN + 4
  }
  const section = (title: string) => {
    ensure(20)
    y += 8
    text(title.toUpperCase(), MARGIN, 8.5, { bold: true, color: ACCENT })
    y += 1.8
    doc.setDrawColor(...ACCENT)
    doc.setLineWidth(0.3)
    doc.line(MARGIN, y, MARGIN + WIDTH, y)
    y += 4.5
  }

  /** Simple table: column widths in mm, right-aligned except the first column. */
  const table = (head: string[], widths: number[], rows: { cells: string[]; bold?: boolean; muted?: boolean }[]) => {
    const xs: number[] = []
    widths.reduce((x, w) => (xs.push(x), x + w), MARGIN)
    const cell = (s: string, i: number, size: number, opts: Parameters<typeof text>[3] = {}) =>
      i === 0 ? text(s, xs[i] + 1.5, size, opts) : text(s, xs[i] + widths[i] - 1.5, size, { ...opts, align: 'right' })
    head.forEach((h, i) => cell(h, i, 7.5, { bold: true, color: MUTED }))
    y += 1.5
    doc.setDrawColor(200, 200, 208)
    doc.setLineWidth(0.2)
    doc.line(MARGIN, y, MARGIN + WIDTH, y)
    y += 4
    rows.forEach((row, n) => {
      ensure(5.4)
      if (row.bold) {
        doc.setFillColor(236, 236, 248)
        doc.rect(MARGIN, y - 3.6, WIDTH, 5.4, 'F')
      } else if (n % 2) {
        doc.setFillColor(246, 246, 249)
        doc.rect(MARGIN, y - 3.6, WIDTH, 5.4, 'F')
      }
      row.cells.forEach((c, i) => cell(c, i, 8.5, { bold: row.bold, color: row.muted ? MUTED : INK }))
      y += 5.4
    })
  }

  // Header -------------------------------------------------------------------------------------
  text(t('Report for the paediatrician'), MARGIN, 17, { bold: true })
  text('Lausemaus', MARGIN + WIDTH, 9, { color: ACCENT, bold: true, align: 'right' })
  y += 7
  text(`${baby.name} · ${t('born {date}', { date: fmtDate(Date.parse(baby.birthDate + 'T12:00:00')) })} · ${fmtAge(baby.birthDate, now)} · ${t(baby.sex === 'female' ? 'Girl' : 'Boy')}`, MARGIN, 10.5)
  y += 5
  text(`${t('{n} days: {from} – {to}', { n: r.days.length, from: fmtDate(r.from), to: fmtDate(r.to) })} · ${t('created {date}', { date: fmtDate(now) })}`, MARGIN, 8.5, { color: MUTED })

  // Growth -------------------------------------------------------------------------------------
  section(t('Growth (WHO percentiles)'))
  if (r.growth.length) {
    const v = (g: Report['growth'][number], m: Measure, unit: string, digits: number) => {
      const x = g.values[m]
      return x ? `${fmtNum(x.value, digits)} ${unit}${pct(x.percentile)}` : '–'
    }
    table(
      [t('Date'), t('Age (days)'), t('Weight'), t('Length'), t('Head'), t('Measured by')],
      [34, 24, 34, 30, 30, 26],
      r.growth.map((g) => ({ cells: [fmtDate(g.at), String(g.ageDays), v(g, 'weight', 'kg', 3), v(g, 'length', 'cm', 1), v(g, 'head', 'cm', 1), optionName(g.source)] })),
    )
  } else {
    text(t('No measurements yet.'), MARGIN, 9, { color: MUTED })
  }

  // Days ---------------------------------------------------------------------------------------
  section(t('Sleep, feeds and diapers per day'))
  const avg = r.average
  table(
    [t('Day'), t('Night (h:mm)'), t('Day (h:mm)'), t('Naps'), t('Breastfeeds'), t('Bottles'), t('Bottle ml'), t('Solids'), t('Wet'), t('Dirty')],
    [22, 20, 18, 14, 21, 16, 19, 15, 16, 17],
    [
      ...r.days.map((d) => ({
        muted: !d.logged,
        cells: d.logged
          ? [weekday(d.day), hm(d.nightMs), hm(d.dayMs), String(d.naps), String(d.breastfeeds), String(d.bottles), fmtNum(d.bottleMl), String(d.solids), String(d.wet), String(d.dirty)]
          : [weekday(d.day), '–', '–', '–', '–', '–', '–', '–', '–', '–'],
      })),
      ...(avg ? [{
        bold: true,
        cells: [t('Average'), hm(avg.nightMs), hm(avg.dayMs), one(avg.naps), one(avg.breastfeeds), one(avg.bottles), fmtNum(avg.bottleMl), one(avg.solids), one(avg.wet), one(avg.dirty)],
      }] : []),
    ],
  )
  y += 1
  text(t('Night = 19:00–07:00, day = 07:00–19:00. The average counts only days with entries.'), MARGIN, 7.5, { color: MUTED })

  // Temperatures -------------------------------------------------------------------------------
  if (r.temperatures.length) {
    section(t('Temperatures'))
    const byDay = new Map<string, Report['temperatures']>()
    for (const x of r.temperatures) {
      const k = weekday(x.at)
      byDay.set(k, [...(byDay.get(k) ?? []), x])
    }
    table([t('Day'), t('Highest'), t('Readings')], [26, 22, 130], [...byDay].map(([d, list]) => {
      const max = Math.max(...list.map((x) => x.celsius))
      const all = list.map((x) => `${fmtTime(x.at)} ${fmtNum(x.celsius, 1)}`).join(' · ')
      return { cells: [d, `${fmtNum(max, 1)} °C`, all.length > 80 ? all.slice(0, 79) + '…' : all], bold: max >= 38 }
    }))
    y += 1
    text(t('°C; rows in bold had a fever (38 °C or more).'), MARGIN, 7.5, { color: MUTED })
  }

  // Symptoms -----------------------------------------------------------------------------------
  if (r.symptoms.length) {
    section(t('Symptoms'))
    table([t('Day'), t('Time'), t('Symptoms'), t('How bad')], [26, 16, 110, 26], r.symptoms.map((x) => ({
      cells: [weekday(x.at), fmtTime(x.at), clip([x.payload.symptoms.map(optionName).join(', '), x.note ?? ''].filter(Boolean).join(' – '), 75), optionName(x.payload.severity)],
      bold: x.payload.severity === 'severe',
    })))
  }

  // Medication ---------------------------------------------------------------------------------
  section(t('Medication'))
  if (!r.medication.length) text(t('None logged in this period.'), MARGIN, 9, { color: MUTED })
  for (const m of r.medication) {
    ensure(5)
    const who = m.by.map((id) => members.find((x) => x.userId === id)?.displayName).filter(Boolean).join(', ')
    const when = m.count === 1 ? `${weekday(m.first)} ${fmtTime(m.first)}` : `${m.count}× · ${weekday(m.first)} – ${weekday(m.last)}`
    text(`${m.payload.name} ${fmtNum(m.payload.dose, 2)} ${optionName(m.payload.unit)}`, MARGIN + 1.5, 8.5, { bold: true })
    text(when, MARGIN + 80, 8.5, { color: MUTED })
    if (who) text(who, MARGIN + WIDTH - 1.5, 8.5, { color: MUTED, align: 'right' })
    y += 5
  }

  // Vaccinations -------------------------------------------------------------------------------
  if (r.vaccinations.length) {
    section(t('Vaccinations in this period'))
    for (const v of r.vaccinations) {
      ensure(5)
      text(`${optionName(v.payload.vaccine)}${v.payload.dose ? ` · ${t('dose {n}', { n: v.payload.dose })}` : ''}`, MARGIN + 1.5, 8.5, { bold: true })
      text([fmtDate(v.at), v.payload.product, v.payload.batch ? t('batch {b}', { b: v.payload.batch }) : ''].filter(Boolean).join(' · '), MARGIN + 80, 8.5, { color: MUTED })
      y += 5
    }
  }

  // Milestones and teeth (all so far) ----------------------------------------------------------
  if (r.milestones.length || r.teeth.count) {
    section(t('Milestones and teeth'))
    for (const m of r.milestones) {
      ensure(5)
      text(clip(m.payload.milestone === 'other' ? m.payload.title || optionName('other') : optionName(m.payload.milestone), 45), MARGIN + 1.5, 8.5, { bold: true })
      text(`${fmtDate(m.at)} · ${fmtAge(baby.birthDate, m.at)}`, MARGIN + 80, 8.5, { color: MUTED })
      y += 5
    }
    if (r.teeth.first != null) {
      ensure(5)
      text(t('Teeth'), MARGIN + 1.5, 8.5, { bold: true })
      text(t('{n} of 20 · the first on {date} ({age})', { n: r.teeth.count, date: fmtDate(r.teeth.first), age: fmtAge(baby.birthDate, r.teeth.first) }), MARGIN + 80, 8.5, { color: MUTED })
      y += 5
    }
  }

  // Footer on every page -----------------------------------------------------------------------
  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    y = 297 - 10
    text(t('Logged by the parents with Lausemaus; times are approximate. Percentiles: WHO Child Growth Standards. For information only.'), MARGIN, 7, { color: MUTED })
    if (pages > 1) text(`${p} / ${pages}`, MARGIN + WIDTH, 7, { color: MUTED, align: 'right' })
  }

  return doc.output('blob')
}
