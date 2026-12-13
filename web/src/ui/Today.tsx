import { useState, type CSSProperties } from 'react'
import { AlertTriangle, ArrowUp, Circle, CircleDashed, Droplet, Droplets, History, Moon, Pause, Play, Plus, Sparkles, Square, Stethoscope, Syringe, X, type LucideIcon } from 'lucide-react'
import { t } from '../i18n'
import { reminders, type Reminder } from '../domain/checkups'
import { ageDays } from '../domain/growth'
import { mergeDuplicates, newEvent, pauseSleep, resumeSleep, switchSide, type LogInput } from '../domain/mutations'
import { parseEntry } from '../domain/parse'
import { asleepMs, BOTTLE_CONTENTS, DIAPER_KINDS, openPause, otherSide, readBottle, readBreastfeed, readSleep, lastSide, type BottleContent, type Side } from '../domain/payloads'
import { bottleChoices } from '../domain/settings'
import { predictNextSleep } from '../domain/sleep'
import { daySummary, isForgotten, todayStatus } from '../domain/rules'
import { isTimed, ms, type BabyEvent, type EventType } from '../domain/types'
import { useActions, useSettings } from './actions'
import { Avatar, DateInput, Group, SectionHead, Segmented, Sheet, TimeChips } from './common'
import { useNow, useSnapshot, useStore, useUi } from './context'
import { fmtAgo, fmtClock, fmtDate, fmtDateTime, fmtDuration, fmtNum, fmtTime, fromInput, optionName, summary, toInput, typeName } from './format'
import { hueStyle, TypeIcon } from './icons'
import { MedicationToday } from './Medications'
import { EventRow } from './Timeline'

type QuickSheet = { kind: 'start'; type: EventType } | { kind: 'diaper' } | { kind: 'bottle' } | { kind: 'more' } | { kind: 'stopAt'; id: string } | { kind: 'confirm'; input: LogInput } | null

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
  const prediction = predictNextSleep(ageDays(snap.baby.birthDate, now), visible, now)
  const { prefs } = useSettings()

  // The person's own buttons (Settings > Quick buttons), then "More" for everything else.
  const tap = (type: EventType) => () =>
    type === 'breastfeed' || type === 'sleep' || type === 'pump' ? setSheet({ kind: 'start', type })
      : type === 'diaper' ? setSheet({ kind: 'diaper' })
      : type === 'bottle' ? setSheet({ kind: 'bottle' })
      : ui.openForm(type)
  const grid: { type: EventType; label: string; onTap: () => void }[] = [
    ...prefs.quickButtons.map((type) => ({ type, label: typeName(type), onTap: tap(type) })),
    { type: 'note', label: t('More'), onTap: () => setSheet({ kind: 'more' }) },
  ]

  return (
    <div className="screen">
      <DuplicateBanners />
      <Reminders now={now} />

      <section className="status-grid">
        <Status type={status.lastFeed?.type ?? 'bottle'} label={t('Last feed')}
          value={status.lastFeed ? fmtAgo(ms(status.lastFeed.startedAt), now) : '—'}
          sub={status.lastFeed ? summary(status.lastFeed, now) : ''} />
        <Status type="sleep" label={status.asleepSince != null ? t('Asleep for') : t('Awake for')}
          value={status.asleepSince != null ? fmtDuration(now - status.asleepSince) : status.awakeSince ? fmtDuration(now - status.awakeSince) : '—'}
          sub={status.asleepSince != null ? t('since {time}', { time: fmtTime(status.asleepSince) }) : status.runningSleep ? t('sleep paused') : ''} />
        <Status type="diaper" label={t('Last diaper')}
          value={status.lastDiaper ? fmtAgo(ms(status.lastDiaper.startedAt), now) : '—'}
          sub={status.lastDiaper ? summary(status.lastDiaper) : ''} />
        <Status type="breastfeed" label={t('Next side')} value={status.nextSide ? optionName(status.nextSide) : '—'} sub="" />
      </section>

      {prediction && <PredictionCard p={prediction} now={now} />}

      <MedicationToday />

      {running.length > 0 && (
        <div className="stack">
          {running.map((e) => (
            <RunningTimer key={e.id} e={e} now={now} onStopAt={() => setSheet({ kind: 'stopAt', id: e.id })} />
          ))}
        </div>
      )}

      <section>
        <SectionHead title={t('Log')} />
        <QuickEntry nextSide={status.nextSide} onConfirm={(input) => setSheet({ kind: 'confirm', input })} />
        <div className="quick">
          {grid.map((g) => (
            <button key={g.label} className="quick-btn" onClick={g.onTap}>
              {g.label === t('More')
                ? <span className="type-icon lg neutral"><Plus size={26} /></span>
                : <TypeIcon type={g.type} size="lg" />}
              <span>{g.label}</span>
            </button>
          ))}
        </div>
      </section>

      <section>
        <SectionHead title={t('Today')} />
        <div className="card totals">
          <div><b>{totals.feedCount}</b><span>{t('feeds')}</span></div>
          <div><b>{fmtNum(totals.bottleMl)} ml</b><span>{t('bottle')}</span></div>
          <div><b>{fmtDuration(totals.sleepMs)}</b><span>{t('sleep')}</span></div>
          <div><b>{totals.wetDiapers} / {totals.dirtyDiapers}</b><span>{t('wet / dirty')}</span></div>
        </div>
      </section>

      <section>
        <SectionHead title={t('Recent')} />
        {recent.length > 0
          ? <ul className="list">{recent.map((e) => <EventRow key={e.id} e={e} now={now} />)}</ul>
          : <div className="card empty"><History size={28} />{t('Nothing logged in this period.')}</div>}
      </section>

      {sheet?.kind === 'start' && <StartSheet type={sheet.type} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'diaper' && <DiaperSheet onClose={() => setSheet(null)} />}
      {sheet?.kind === 'bottle' && <BottleSheet onClose={() => setSheet(null)} />}
      {sheet?.kind === 'more' && <MoreSheet shown={prefs.quickButtons} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'stopAt' && <StopAtSheet id={sheet.id} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'confirm' && <ConfirmSheet input={sheet.input} onClose={() => setSheet(null)} />}
    </div>
  )
}

function Status({ type, label, value, sub }: { type: EventType; label: string; value: string; sub: string }) {
  return (
    <div className="card status">
      <div className="status-top">
        <TypeIcon type={type} size="sm" />
        <span className="status-label">{label}</span>
      </div>
      <div>
        <div className="status-value">{value}</div>
        <div className="status-sub">{sub}</div>
      </div>
    </div>
  )
}

function RunningTimer({ e, now, onStopAt }: { e: BabyEvent; now: number; onStopAt: () => void }) {
  const store = useStore()
  const { stop } = useActions()
  const ui = useUi()
  const side = e.type === 'breastfeed' ? lastSide(readBreastfeed(e.payload)) : null
  const forgotten = isForgotten(e, now)
  // A sleep shows the time asleep without the wakings, or how long the baby has been awake during one.
  const sleep = e.type === 'sleep'
  const waking = sleep ? openPause(e) : null
  const wakings = sleep ? readSleep(e.payload).pauses.length : 0
  const clock = waking ? now - ms(waking.start) : sleep ? asleepMs(e, now) : now - ms(e.startedAt)
  return (
    <section className={`timer ${forgotten ? 'warn' : ''}`} style={hueStyle(e.type)}>
      {forgotten && (
        <p className="callout">
          <AlertTriangle size={18} />
          {e.type === 'sleep' ? t('Still sleeping? This timer has been running for a long time.') : t('Still feeding? This timer has been running for over an hour.')}
        </p>
      )}
      <div className="timer-row" onClick={() => ui.openDetail(e.id)}>
        <TypeIcon type={e.type} size="lg" />
        <div className="grow">
          <div className="live">{waking ? t('awake') : t('running')}</div>
          <div className="timer-title">
            {typeName(e.type)}{side ? ` · ${optionName(side)}` : ''} <Avatar member={store.member(e.createdBy)} />
          </div>
          <div className="timer-since">
            {waking ? t('awake since {time}', { time: fmtTime(ms(waking.start)) }) : t('since {time}', { time: fmtTime(ms(e.startedAt)) })}
            {wakings > 0 && !waking && ` · ${t('woke {n}×', { n: wakings })}`}
          </div>
        </div>
        <span className="clock">{fmtClock(clock)}</span>
      </div>
      {sleep && (waking ? (
        <button className="btn wide" onClick={() => store.apply(resumeSleep(e, Date.now(), store.ctx()))}><Moon size={16} />{t('Asleep again')}</button>
      ) : (
        <button className="btn wide" onClick={() => {
          store.apply(pauseSleep(e, Date.now(), store.ctx()))
          ui.toast(t('Sleep paused. Tap "Asleep again" when the baby is back asleep.'))
        }}><Pause size={16} />{t('Woke up briefly')}</button>
      ))}
      {side && (
        <button className="btn wide" onClick={() => store.apply(switchSide(e, Date.now(), store.ctx()))}>
          {t('Switch to {side}', { side: optionName(otherSide(side)) })}
        </button>
      )}
      <div className="btn-row">
        <button className="btn" onClick={onStopAt}>{t('Stopped at…')}</button>
        <button className="btn primary" onClick={() => stop(e.id)}><Square size={15} fill="currentColor" />{t('Stop')}</button>
      </div>
    </section>
  )
}

function StartSheet({ type, onClose }: { type: EventType; onClose: () => void }) {
  const [ago, setAgo] = useState(0)
  const { start } = useActions()
  const ui = useUi()
  const go = async (side?: Side) => {
    if (await start(type, Date.now() - ago * 60_000, side)) onClose()
  }
  return (
    <Sheet title={typeName(type)} onClose={onClose}>
      <Group label={t('Started')}><TimeChips value={ago} onChange={setAgo} /></Group>
      {type === 'breastfeed' ? (
        <div className="btn-row">
          {(['left', 'right'] as const).map((s) => (
            <button key={s} className="btn big primary" aria-label={t('Start {side}', { side: optionName(s) })} onClick={() => go(s)}>
              <Play size={16} fill="currentColor" />{optionName(s)}
            </button>
          ))}
        </div>
      ) : (
        <button className="btn big primary wide" onClick={() => go()}><Play size={16} fill="currentColor" />{t('Start timer')}</button>
      )}
      <button className="btn ghost wide" onClick={() => { onClose(); ui.openForm(type) }}>{t('Log a past entry…')}</button>
    </Sheet>
  )
}

function DiaperSheet({ onClose }: { onClose: () => void }) {
  const [ago, setAgo] = useState(0)
  const { log } = useActions()
  const ui = useUi()
  const kinds: Record<string, { icon: LucideIcon; hue: number }> = {
    wet: { icon: Droplet, hue: 205 }, dirty: { icon: Circle, hue: 30 }, mixed: { icon: Droplets, hue: 265 }, dry: { icon: CircleDashed, hue: 150 },
  }
  return (
    <Sheet title={typeName('diaper')} onClose={onClose}>
      <Group label={t('When')}><TimeChips value={ago} onChange={setAgo} /></Group>
      <div className="choices">
        {DIAPER_KINDS.map((k) => {
          const { icon: Icon, hue } = kinds[k]
          return (
            <button key={k} className="choice" onClick={async () => {
              if (await log({ type: 'diaper', startedAt: Date.now() - ago * 60_000, payload: { kind: k, colorNote: null } })) onClose()
            }}>
              <span className="type-icon" style={{ '--h': hue } as CSSProperties}><Icon size={20} /></span>
              <span>{optionName(k)}</span>
            </button>
          )
        })}
      </div>
      <button className="btn ghost wide" onClick={() => { onClose(); ui.openForm('diaper') }}>{t('With details…')}</button>
    </Sheet>
  )
}

/** One tap logs a usual amount (Settings > Usual bottle amounts) with the chosen content. */
function BottleSheet({ onClose }: { onClose: () => void }) {
  const snap = useSnapshot()
  const ui = useUi()
  const { log } = useActions()
  const { settings } = useSettings()
  const lastBottle = snap.events.find((e) => !e.deletedAt && e.type === 'bottle')
  const [ago, setAgo] = useState(0)
  const [content, setContent] = useState<BottleContent>(lastBottle ? readBottle(lastBottle.payload).content : 'formula')
  return (
    <Sheet title={typeName('bottle')} onClose={onClose}>
      <Group label={t('When')}><TimeChips value={ago} onChange={setAgo} /></Group>
      <Group label={t('Content')}><Segmented options={BOTTLE_CONTENTS} value={content} onChange={setContent} label={optionName} /></Group>
      <div className="choices">
        {bottleChoices(settings, snap.events).map((ml) => (
          <button key={ml} className="choice" onClick={async () => {
            if (await log({ type: 'bottle', startedAt: Date.now() - ago * 60_000, amountMl: ml, payload: { content } })) onClose()
          }}>
            <span className="choice-amount">{ml}</span>
            <span>ml</span>
          </button>
        ))}
      </div>
      <button className="btn ghost wide" onClick={() => { onClose(); ui.openForm('bottle') }}>{t('Other amount…')}</button>
    </Sheet>
  )
}

/** Everything that isn't one of the quick buttons. */
function MoreSheet({ shown, onClose }: { shown: EventType[]; onClose: () => void }) {
  const ui = useUi()
  const types = (['growth', 'temperature', 'symptom', 'note', 'milestone', 'tooth', 'vaccination', 'checkup', 'sleep', 'breastfeed', 'bottle', 'diaper', 'solids',
    'pump', 'medication'] as EventType[])
    .filter((x) => !shown.includes(x) || isTimed(x)) // timers also open here as a form, for past entries
  return (
    <Sheet title={t('Log')} onClose={onClose}>
      <div className="choices">
        {types.map((type) => (
          <button key={type} className="choice" onClick={() => { onClose(); ui.openForm(type) }}>
            <TypeIcon type={type} />
            <span>{typeName(type)}</span>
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
      <div className="segmented">
        {[5, 10, 15, 30].map((m) => (
          <button key={m} type="button" onClick={() => setValue(toInput(Date.now() - m * 60_000))}>−{m} {t('min')}</button>
        ))}
      </div>
      <DateInput type="datetime-local" value={value} aria-label={t('Stopped at…')} onChange={setValue} />
      {invalid && <p className="error-box">{t('The end must be after the start and not in the future.')}</p>}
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
            <p className="banner-msg">
              <AlertTriangle size={18} />
              <span>{t('{who} also logged {what} at {time}. Same thing?', { who, what: typeName(b.type), time: fmtTime(ms(b.startedAt)) })}</span>
            </p>
            <div className="btn-row">
              <button className="btn surface" onClick={() => store.dismissDuplicate(a.id, b.id)}>{t('Keep both')}</button>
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

function PredictionCard({ p, now }: { p: NonNullable<ReturnType<typeof predictNextSleep>>; now: number }) {
  const diff = p.at - now
  const when = Math.abs(diff) <= 15 * 60_000 ? t('now') : diff > 0 ? t('in {d}', { d: fmtDuration(diff) }) : t('{d} overdue', { d: fmtDuration(-diff) })
  return (
    <section className="card prediction" style={hueStyle('sleep')}>
      <div className="status-top">
        <TypeIcon type="sleep" size="sm" />
        <span className="status-label">{p.bedtime ? t('Bedtime around') : t('Next nap around')}</span>
        <span className={`pill ${diff < -15 * 60_000 ? 'warn' : ''}`}>{when}</span>
      </div>
      <div className="prediction-row">
        <div className="status-value">{fmtTime(p.at)}</div>
        <div className="status-sub">{fmtTime(p.from)}–{fmtTime(p.to)}</div>
      </div>
      <p className="hint flush">
        {p.window.samples
          ? t('Wake window {d}, from age and {n} naps in the last 7 days.', { d: fmtDuration(p.window.ms), n: p.window.samples })
          : t('Wake window {d}, typical for this age. Gets more personal as you log naps.', { d: fmtDuration(p.window.ms) })}
      </p>
    </section>
  )
}

const DISMISSED_REMINDERS = 'babylog:dismissedReminders'
const loadDismissed = (): string[] => {
  try { return JSON.parse(localStorage.getItem(DISMISSED_REMINDERS) ?? '[]') } catch { return [] }
}

function Reminders({ now }: { now: number }) {
  const snap = useSnapshot()
  const ui = useUi()
  const [dismissed, setDismissed] = useState(loadDismissed)
  const list = reminders(snap.baby.birthDate, snap.events.filter((e) => !e.deletedAt), now)
    .filter((r) => !dismissed.includes(`${snap.baby.id}:${r.key}`))
  if (!list.length) return null
  const dismiss = (r: Reminder) => {
    const next = [...dismissed, `${snap.baby.id}:${r.key}`]
    setDismissed(next)
    try { localStorage.setItem(DISMISSED_REMINDERS, JSON.stringify(next)) } catch { /* private mode */ }
  }
  return (
    <div className="stack">
      {list.map((r) => (
        <div key={r.key} className="card reminder" onClick={() => ui.goTo('health')}>
          <span className="type-icon" style={hueStyle(r.kind === 'exam' ? 'checkup' : 'vaccination')}>
            {r.kind === 'exam' ? <Stethoscope size={20} /> : <Syringe size={20} />}
          </span>
          <div className="grow">
            {r.kind === 'exam' ? (
              <>
                <div className="event-title">{r.exam.state === 'open' ? t('{exam} is due', { exam: r.exam.exam }) : t('{exam} coming up', { exam: r.exam.exam })}</div>
                <div className="event-sub">{t('{from} – {to}', { from: fmtDate(r.exam.from), to: fmtDate(r.exam.to - 86_400_000) })}</div>
              </>
            ) : (
              <>
                <div className="event-title">{t('Vaccinations from {date}', { date: fmtDate(r.dueAt) })}</div>
                <div className="event-sub">{r.doses.map((d) => optionName(d.vaccine)).join(', ')}</div>
              </>
            )}
          </div>
          <button className="icon-btn" aria-label={t('Dismiss')} onClick={(e) => { e.stopPropagation(); dismiss(r) }}><X size={16} /></button>
        </div>
      ))}
    </div>
  )
}

/** Type or dictate an entry; parsed on the phone (domain/parse.ts). */
function QuickEntry({ nextSide, onConfirm }: { nextSide: Side | null; onConfirm: (input: LogInput) => void }) {
  const snap = useSnapshot()
  const ui = useUi()
  const { start, stop } = useActions()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    const lastBottle = snap.events.find((e) => !e.deletedAt && e.type === 'bottle')
    const r = parseEntry(text, Date.now(), { bottleContent: lastBottle ? readBottle(lastBottle.payload).content : undefined })
    if (!r) { setError(t('Sorry, I didn\'t get that. Try "bottle 120 at 8", "wet diaper" or "nap 13:00-14:30".')); return }
    setError(null)
    if (r.action === 'log') onConfirm(r.input)
    else if (r.action === 'form') ui.openForm(r.input.type, undefined, r.input)
    else if (r.action === 'start') { if (!(await start(r.type, r.at, r.side ?? nextSide ?? undefined))) return }
    else {
      const running = snap.events.find((e) => !e.deletedAt && e.isRunning && e.type === r.type)
      if (!running) { setError(t('No {type} timer is running.', { type: typeName(r.type) })); return }
      stop(running.id, r.at)
    }
    setText('')
  }

  return (
    <div className="stack quick-entry-wrap">
      <form className="quick-entry" onSubmit={(e) => { e.preventDefault(); if (text.trim()) submit() }}>
        <Sparkles size={18} />
        <input className="bare" value={text} onChange={(e) => { setText(e.target.value); setError(null) }} enterKeyHint="send" autoComplete="off" autoCorrect="off"
          aria-label={t('Type an entry')} placeholder={t('e.g. "bottle 120 at 8"')} />
        <button type="submit" className="send" disabled={!text.trim()} aria-label={t('Log')}><ArrowUp size={18} strokeWidth={2.5} /></button>
      </form>
      {error && <p className="error-box">{error}</p>}
    </div>
  )
}

function ConfirmSheet({ input, onClose }: { input: LogInput; onClose: () => void }) {
  const store = useStore()
  const ui = useUi()
  const { log } = useActions()
  const e = newEvent(input, store.ctx())
  return (
    <Sheet title={t('Log this?')} onClose={onClose}>
      <div className="card detail-head">
        <TypeIcon type={e.type} size="lg" />
        <div className="grow">
          <div className="detail-title">{typeName(e.type)}</div>
          <div className="event-sub">{summary(e)}</div>
          <div className="muted small">{fmtDateTime(input.startedAt)}{input.endedAt ? ` – ${fmtTime(input.endedAt)}` : ''}</div>
        </div>
      </div>
      <div className="btn-row">
        <button className="btn surface" onClick={() => { onClose(); ui.openForm(input.type, undefined, input) }}>{t('Edit')}</button>
        <button className="btn primary" onClick={async () => { if (await log(input)) onClose() }}>{t('Log')}</button>
      </div>
    </Sheet>
  )
}
