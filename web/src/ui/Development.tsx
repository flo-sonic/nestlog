// Trends > Milestones: the common milestones with the date each was first reached, and the teeth that have come
// through on a chart laid out like a dentist's (looking at the baby: its right is on the left).

import { Plus, Star } from 'lucide-react'
import { t } from '../i18n'
import { milestones, teeth } from '../domain/development'
import { MILESTONES, TEETH } from '../domain/payloads'
import { ms, type BabyEvent } from '../domain/types'
import type { ReactNode } from 'react'
import { SectionHead } from './common'
import { useSnapshot, useUi } from './context'
import { fmtAge, fmtDate, optionName, summary, toothName } from './format'
import { hueStyle, TypeIcon } from './icons'

/** A row with the date and the baby's age instead of the time of day, which doesn't matter here. */
function Row({ icon, title, sub, onClick, end }: { icon: ReactNode; title: string; sub?: string; onClick: () => void; end?: ReactNode }) {
  return (
    <li className="event-row tap" onClick={onClick}>
      {icon}
      <div className="grow">
        <div className="event-title">{title}</div>
        {sub && <div className="event-sub">{sub}</div>}
      </div>
      {end}
    </li>
  )
}

export function Development() {
  const snap = useSnapshot()
  const ui = useUi()
  const { reached, other } = milestones(snap.events)
  const have = teeth(snap.events)
  const when = (e: BabyEvent) => `${fmtDate(ms(e.startedAt))} · ${fmtAge(snap.baby.birthDate, ms(e.startedAt))}`
  const byTime = (a: BabyEvent, b: BabyEvent) => ms(a.startedAt) - ms(b.startedAt)

  return (
    <>
      <section>
        <SectionHead title={t('Milestones')}>
          <button className="link small-link" onClick={() => ui.openForm('milestone')}><Plus size={16} />{t('Add')}</button>
        </SectionHead>
        <ul className="list">
          {MILESTONES.filter((m) => m !== 'other').map((m) => {
            const e = reached.get(m)
            return (
              <Row key={m} title={optionName(m)} sub={e && when(e)} end={!e && <span className="pill muted">{t('not yet')}</span>}
                icon={<span className={`type-icon sm ${e ? '' : 'neutral'}`} style={hueStyle('milestone')}><Star size={16} fill={e ? 'currentColor' : 'none'} /></span>}
                onClick={() => (e ? ui.openDetail(e.id)
                  : ui.openForm('milestone', undefined, { type: 'milestone', startedAt: Date.now(), payload: { milestone: m, title: '' } }))} />
            )
          })}
          {other.map((e) => (
            <Row key={e.id} title={summary(e)} sub={when(e)} onClick={() => ui.openDetail(e.id)}
              icon={<span className="type-icon sm" style={hueStyle('milestone')}><Star size={16} fill="currentColor" /></span>} />
          ))}
        </ul>
        <p className="hint">{t('Every baby develops at their own pace, and the order is only a rough guide. Tap a milestone to record the day.')}</p>
      </section>

      <section>
        <SectionHead title={t('Teeth ({n} of 20)', { n: have.size })} />
        <div className="stack">
          <div className="card stack">
            <div className="teeth" role="group" aria-label={t('Teeth')}>
              {TEETH.map((x, i) => {
                const e = have.get(x)
                // Columns 1–5 and 7–11; column 6 is the gap in the middle.
                const col = (i % 10) + 1 + (i % 10 >= 5 ? 1 : 0)
                const label = `${toothName(x)}: ${e ? fmtDate(ms(e.startedAt)) : t('not yet')}`
                return (
                  <button key={x} type="button" className={`tooth ${i < 10 ? 'upper' : 'lower'} ${e ? 'on' : ''}`}
                    style={{ ...hueStyle('tooth'), gridColumn: col }} aria-label={label} title={label}
                    onClick={() => (e ? ui.openDetail(e.id) : ui.openForm('tooth', undefined, { type: 'tooth', startedAt: Date.now(), payload: { tooth: x } }))} />
                )
              })}
            </div>
            <div className="teeth-sides muted small"><span>{optionName('right')}</span><span>{optionName('left')}</span></div>
            <p className="hint flush">{t('Upper teeth on top. Left and right as seen from your baby, as on a dentist’s chart. Tap a tooth when it comes through.')}</p>
          </div>
          {have.size > 0 && (
            <ul className="list">
              {[...have.values()].sort(byTime).map((e) => (
                <Row key={e.id} title={summary(e)} sub={when(e)} onClick={() => ui.openDetail(e.id)} icon={<TypeIcon type="tooth" size="sm" />} />
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  )
}
