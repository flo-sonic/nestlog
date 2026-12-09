import { useState } from 'react'
import { t } from '../i18n'
import { mergeDuplicates, switchSide } from '../domain/mutations'
import { DIAPER_KINDS, otherSide, readBreastfeed, lastSide, type Side } from '../domain/payloads'
import { daySummary, isForgotten, todayStatus } from '../domain/rules'
import { ms, type BabyEvent, type EventType } from '../domain/types'
import { useActions } from './actions'
import { Avatar, Sheet, TimeChips } from './common'
import { useNow, useSnapshot, useStore, useUi } from './context'
import { fmtAgo, fmtClock, fmtDuration, fmtNum, fmtTime, fromInput, ICONS, optionName, summary, toInput, typeName } from './format'
import { EventRow } from './Timeline'

type QuickSheet = { kind: 'start'; type: EventType } | { kind: 'diaper' } | { kind: 'more' } | { kind: 'stopAt'; id: string } | null

export function Today() {
  const snap = useSnapshot()
  const now = useNow(1000)
  const ui = useUi()
  const [sheet, setSheet] = useState<QuickSheet>(null)
  const visible = snap.events.filter((e) => !e.deletedAt)
  const status = todayStatus(visible)
  const totals = daySummary(now, visible, now)
  const running = visible.filter((e) => e.isRunning)
  const recent = visible.slice(0, 5)

  const grid: { type: EventType; label: string; onTap: () => void }[] = [
    { type: 'breastfeed', label: typeName('breastfeed'), onTap: () => setSheet({ kind: 'start', type: 'breastfeed' }) },
    { type: 'bottle', label: typeName('bottle'), onTap: () => ui.openForm('bottle') },
    { type: 'sleep', label: typeName('sleep'), onTap: () => setSheet({ kind: 'start', type: 'sleep' }) },
    { type: 'diaper', label: typeName('diaper'), onTap: () => setSheet({ kind: 'diaper' }) },
    { type: 'solids', label: typeName('solids'), onTap: () => ui.openForm('solids') },
    { type: 'pump', label: typeName('pump'), onTap: () => setSheet({ kind: 'start', type: 'pump' }) },
    { type: 'medication', label: typeName('medication'), onTap: () => ui.openForm('medication') },
    { type: 'note', label: t('More'), onTap: () => setSheet({ kind: 'more' }) },
  ]

  return (
    <div className="screen">
      <DuplicateBanners />

      <section className="cards">
        <div className="card">
          <div className="card-label">{t('Last feed')}</div>
          <div className="card-value">{status.lastFeed ? fmtAgo(ms(status.lastFeed.startedAt), now) : '—'}</div>
          <div className="card-sub">{status.lastFeed ? `${ICONS[status.lastFeed.type]} ${summary(status.lastFeed, now)}` : ''}</div>
        </div>
        <div className="card">
          <div className="card-label">{status.runningSleep ? t('Asleep for') : t('Awake for')}</div>
          <div className="card-value">
            {status.runningSleep ? fmtDuration(now - ms(status.runningSleep.startedAt)) : status.awakeSince ? fmtDuration(now - status.awakeSince) : '—'}
          </div>
          <div className="card-sub">{status.runningSleep ? t('since {time}', { time: fmtTime(ms(status.runningSleep.startedAt)) }) : ''}</div>
        </div>
        <div className="card">
          <div className="card-label">{t('Last diaper')}</div>
          <div className="card-value">{status.lastDiaper ? fmtAgo(ms(status.lastDiaper.startedAt), now) : '—'}</div>
          <div className="card-sub">{status.lastDiaper ? summary(status.lastDiaper) : ''}</div>
        </div>
        <div className="card">
          <div className="card-label">{t('Next side')}</div>
          <div className="card-value">{status.nextSide ? optionName(status.nextSide) : '—'}</div>
          <div className="card-sub" />
        </div>
      </section>

      {running.map((e) => (
        <RunningTimer key={e.id} e={e} now={now} onStopAt={() => setSheet({ kind: 'stopAt', id: e.id })} />
      ))}

      <section className="totals">
        <h3>{t('Today')}</h3>
        <div className="totals-grid">
          <div><b>{totals.feedCount}</b><span>{t('feeds')}</span></div>
          <div><b>{fmtNum(totals.bottleMl)} ml</b><span>{t('bottle')}</span></div>
          <div><b>{fmtDuration(totals.sleepMs)}</b><span>{t('sleep')}</span></div>
          <div><b>{totals.wetDiapers} / {totals.dirtyDiapers}</b><span>{t('wet / dirty')}</span></div>
        </div>
      </section>

      <section className="quick">
        {grid.map((g) => (
          <button key={g.label} className="quick-btn" onClick={g.onTap}>
            <span className="quick-icon">{g.label === t('More') ? '＋' : ICONS[g.type]}</span>
            <span>{g.label}</span>
          </button>
        ))}
      </section>

      {recent.length > 0 && (
        <section>
          <h3>{t('Recent')}</h3>
          <ul className="list">{recent.map((e) => <EventRow key={e.id} e={e} now={now} />)}</ul>
        </section>
      )}

      {sheet?.kind === 'start' && <StartSheet type={sheet.type} nextSide={status.nextSide} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'diaper' && <DiaperSheet onClose={() => setSheet(null)} />}
      {sheet?.kind === 'more' && <MoreSheet onClose={() => setSheet(null)} />}
      {sheet?.kind === 'stopAt' && <StopAtSheet id={sheet.id} onClose={() => setSheet(null)} />}
    </div>
  )
}

function RunningTimer({ e, now, onStopAt }: { e: BabyEvent; now: number; onStopAt: () => void }) {
  const store = useStore()
  const { stop } = useActions()
  const ui = useUi()
  const side = e.type === 'breastfeed' ? lastSide(readBreastfeed(e.payload)) : null
  const forgotten = isForgotten(e, now)
  return (
    <section className={`timer ${forgotten ? 'warn' : ''}`}>
      {forgotten && (
        <p className="banner-text">
          {e.type === 'sleep' ? t('Still sleeping? This timer has been running for a long time.') : t('Still feeding? This timer has been running for over an hour.')}
        </p>
      )}
      <div className="timer-row" onClick={() => ui.openDetail(e.id)}>
        <span className="timer-icon">{ICONS[e.type]}</span>
        <div className="grow">
          <div className="timer-title">
            {typeName(e.type)}{side ? ` · ${optionName(side)}` : ''} <Avatar member={store.member(e.createdBy)} />
          </div>
          <div className="muted">{t('since {time}', { time: fmtTime(ms(e.startedAt)) })}</div>
        </div>
        <span className="clock">{fmtClock(now - ms(e.startedAt))}</span>
      </div>
      <div className="row">
        {side && (
          <button className="btn" onClick={() => store.apply(switchSide(e, Date.now(), store.ctx()))}>
            {t('Switch to {side}', { side: optionName(otherSide(side)) })}
          </button>
        )}
        <button className="btn" onClick={onStopAt}>{t('Stopped at…')}</button>
        <button className="btn primary" onClick={() => stop(e.id)}>{t('Stop')}</button>
      </div>
    </section>
  )
}

function StartSheet({ type, nextSide, onClose }: { type: EventType; nextSide: Side | null; onClose: () => void }) {
  const [ago, setAgo] = useState(0)
  const { start } = useActions()
  const ui = useUi()
  const go = async (side?: Side) => {
    if (await start(type, Date.now() - ago * 60_000, side)) onClose()
  }
  return (
    <Sheet title={typeName(type)} onClose={onClose}>
      <label className="field-label">{t('Started')}</label>
      <TimeChips value={ago} onChange={setAgo} />
      {type === 'breastfeed' ? (
        <div className="row">
          {(['left', 'right'] as const).map((s) => (
            <button key={s} className={`btn big ${s === (nextSide ?? 'left') ? 'primary' : ''}`} onClick={() => go(s)}>
              {t('Start {side}', { side: optionName(s) })}
            </button>
          ))}
        </div>
      ) : (
        <button className="btn big primary wide" onClick={() => go()}>{t('Start timer')}</button>
      )}
      <button className="btn wide" onClick={() => { onClose(); ui.openForm(type) }}>{t('Log a past entry…')}</button>
    </Sheet>
  )
}

function DiaperSheet({ onClose }: { onClose: () => void }) {
  const [ago, setAgo] = useState(0)
  const { log } = useActions()
  const ui = useUi()
  const icons = { wet: '💧', dirty: '💩', mixed: '💧💩', dry: '○' }
  return (
    <Sheet title={typeName('diaper')} onClose={onClose}>
      <TimeChips value={ago} onChange={setAgo} />
      <div className="grid2">
        {DIAPER_KINDS.map((k) => (
          <button key={k} className="btn big" onClick={async () => {
            if (await log({ type: 'diaper', startedAt: Date.now() - ago * 60_000, payload: { kind: k, colorNote: null } })) onClose()
          }}>
            {icons[k]} {optionName(k)}
          </button>
        ))}
      </div>
      <button className="btn wide" onClick={() => { onClose(); ui.openForm('diaper') }}>{t('With details…')}</button>
    </Sheet>
  )
}

function MoreSheet({ onClose }: { onClose: () => void }) {
  const ui = useUi()
  const types: EventType[] = ['growth', 'temperature', 'note', 'sleep', 'breastfeed', 'pump']
  return (
    <Sheet title={t('Log')} onClose={onClose}>
      <div className="grid2">
        {types.map((type) => (
          <button key={type} className="btn big" onClick={() => { onClose(); ui.openForm(type) }}>
            {ICONS[type]} {typeName(type)}
          </button>
        ))}
      </div>
    </Sheet>
  )
}

function StopAtSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const store = useStore()
  const { stop } = useActions()
  const e = store.event(id)
  const [value, setValue] = useState(toInput(Date.now()))
  if (!e) return null
  const at = fromInput(value)
  const invalid = !(at >= ms(e.startedAt)) || at > Date.now() + 60_000
  return (
    <Sheet title={t('Stopped at…')} onClose={onClose}>
      <div className="chips">
        {[5, 10, 15, 30].map((m) => (
          <button key={m} className="chip" onClick={() => setValue(toInput(Date.now() - m * 60_000))}>−{m} {t('min')}</button>
        ))}
      </div>
      <input type="datetime-local" value={value} onChange={(ev) => setValue(ev.target.value)} />
      {invalid && <p className="error">{t('The end must be after the start and not in the future.')}</p>}
      <button className="btn big primary wide" disabled={invalid} onClick={() => { stop(id, at); onClose() }}>{t('Stop')}</button>
    </Sheet>
  )
}

function DuplicateBanners() {
  const snap = useSnapshot()
  const store = useStore()
  const ui = useUi()
  return (
    <>
      {snap.duplicates.map(([a, b]) => {
        const who = store.member(b.createdBy)?.displayName ?? t('Your partner')
        return (
          <div key={a.id + b.id} className="banner">
            <p>
              {t('{who} also logged {what} at {time}. Same thing?', { who, what: typeName(b.type), time: fmtTime(ms(b.startedAt)) })}
            </p>
            <div className="row">
              <button className="btn" onClick={() => store.dismissDuplicate(a.id, b.id)}>{t('Keep both')}</button>
              <button className="btn primary" onClick={() => {
                store.apply(mergeDuplicates(a, b, store.ctx()))
                ui.toast(t('Merged'))
              }}>{t('Merge')}</button>
            </div>
          </div>
        )
      })}
    </>
  )
}
