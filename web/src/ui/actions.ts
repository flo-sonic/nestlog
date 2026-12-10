// UI-level actions shared by several screens: logging with a duplicate check, timers, undo.

import { t } from '../i18n'
import { updateBabySettings, updateMemberPrefs } from '../data/account'
import type { Store } from '../data/store'
import { logEvent, newEvent, softDelete, startBreastfeed, startTimer, stopTimer, type LogInput } from '../domain/mutations'
import { findDuplicates } from '../domain/rules'
import type { Side } from '../domain/payloads'
import { readBabySettings, readMemberPrefs, type BabySettings, type MemberPrefs } from '../domain/settings'
import { DomainError, type EventType } from '../domain/types'
import { useSnapshot, useStore, useUi, type Ui } from './context'
import { fmtTime, summary, typeName } from './format'
import { ms } from '../domain/types'

export function undoDelete(store: Store, id: string) {
  const e = store.event(id)
  if (e) store.apply(softDelete(e, store.ctx(), 'undo'))
}

const visible = (store: Store) => store.getSnapshot().events.filter((e) => !e.deletedAt)

/** Asks before logging something that looks like an event that is already there. */
async function confirmNotDuplicate(store: Store, ui: Ui, input: LogInput, running = false): Promise<boolean> {
  const candidate = newEvent(input, store.ctx(), running)
  const match = findDuplicates(candidate, visible(store))[0]
  if (!match) return true
  const who = store.member(match.existing.createdBy)?.displayName ?? t('Someone')
  return ui.confirm({
    title: match.severity === 'strong' ? t('Already given?') : t('Possible duplicate'),
    message: t('{who} logged {what} at {time}: {summary}.', {
      who, what: typeName(match.existing.type), time: fmtTime(ms(match.existing.startedAt)), summary: summary(match.existing),
    }),
    ok: t('Log anyway'),
    danger: match.severity === 'strong',
  })
}

export function useActions() {
  const store = useStore()
  const ui = useUi()

  /** `checked`: the caller already warned about a duplicate (e.g. the medication interval check). */
  const log = async (input: LogInput, checked = false): Promise<boolean> => {
    const withId = { ...input, id: input.id ?? crypto.randomUUID() }
    if (!checked && !(await confirmNotDuplicate(store, ui, withId))) return false
    store.apply(logEvent(withId, store.ctx()))
    ui.toast(t('{type} logged', { type: typeName(input.type) }), () => undoDelete(store, withId.id))
    return true
  }

  const start = async (type: EventType, at: number, side?: Side): Promise<boolean> => {
    const id = crypto.randomUUID()
    const run = (replacing: boolean) =>
      type === 'breastfeed'
        ? startBreastfeed(side ?? 'left', at, visible(store), store.ctx(), replacing)
        : startTimer({ type, startedAt: at, payload: {}, id }, visible(store), store.ctx(), replacing)
    let m
    try {
      m = run(false)
    } catch (err) {
      if (!(err instanceof DomainError && err.code === 'timerAlreadyRunning')) throw err
      const ok = await ui.confirm({ title: t('A {type} timer is already running', { type: typeName(type) }), message: t('Stop it and start a new one?'), ok: t('Stop and start') })
      if (!ok) return false
      m = run(true)
    }
    store.apply(m)
    const created = m.events.find((e) => e.isRunning)!
    ui.toast(t('{type} started', { type: typeName(type) }), () => undoDelete(store, created.id))
    return true
  }

  const stop = (id: string, at = Date.now()) => {
    const e = store.event(id)
    if (!e) return
    store.apply(stopTimer(e, Math.max(at, ms(e.startedAt)), store.ctx()))
    ui.toast(t('{type} stopped', { type: typeName(e.type) }))
  }

  return { log, start, stop }
}

/** Shared settings of the baby and my own preferences, with savers (these need a connection). */
export function useSettings() {
  const snap = useSnapshot()
  const store = useStore()
  const settings = readBabySettings(snap.baby.settings)
  const me = snap.members.find((m) => m.userId === store.me.userId) ?? store.me
  const prefs = readMemberPrefs(me.prefs)
  const saveSettings = async (next: BabySettings) => {
    await updateBabySettings(snap.baby.id, next)
    store.setBaby({ ...store.baby, settings: { ...next } })
  }
  const savePrefs = async (next: MemberPrefs) => {
    await updateMemberPrefs(snap.baby.id, me.userId, next)
    store.setMembers(store.members.map((m) => (m.userId === me.userId ? { ...m, prefs: { ...next } } : m)))
  }
  return { settings, prefs, saveSettings, savePrefs }
}
