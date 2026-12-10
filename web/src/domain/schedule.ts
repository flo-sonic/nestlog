// What to remind the parents about while the app is closed. The app computes this list from its synced data
// and keeps the server's copy up to date (data/reminders.ts); the `cron` edge function sends due rows. Texts
// are made here in both languages so the server needs no rules or translations of its own. Pure.

import { tr, type Lang } from '../i18n'
import { doseSchedule, examSchedule } from './checkups'
import { medStatus } from './medication'
import { FEED_LIMIT, SLEEP_LIMIT } from './rules'
import type { BabySettings } from './settings'
import { isFeed, ms, type Baby, type BabyEvent, type EventType } from './types'

export type ReminderKind = 'timer' | 'feed' | 'medication' | 'checkup'

export interface Scheduled {
  key: string
  kind: ReminderKind
  fireAt: number
  title: Record<Lang, string>
  body: Record<Lang, string>
}

const H = 3_600_000
const DAY = 24 * H
/** Reminders further ahead than this are left out (they'll be added on a later run). */
export const HORIZON = 45 * DAY
/** Reminders that were due less than this long ago are kept, so a short delay doesn't drop them. */
export const GRACE = H
/** Check-up and vaccination reminders arrive at 09:00 local time. */
const MORNING = 9 * H

const TYPE: Partial<Record<EventType, string>> = { sleep: 'Sleep', breastfeed: 'Breastfeed', pump: 'Pump' }

const both = (key: string, vars?: Record<string, string | number>): Record<Lang, string> =>
  ({ en: tr('en', key, vars), de: tr('de', key, vars) })

/** Texts with a translated part inside, e.g. the type name. */
const bothWith = (key: string, part: string, name: string, vars: Record<string, string | number> = {}): Record<Lang, string> =>
  ({ en: tr('en', key, { ...vars, [name]: tr('en', part) }), de: tr('de', key, { ...vars, [name]: tr('de', part) }) })

const fmtH = (h: number) => String(Math.round(h * 10) / 10)

export function notificationSchedule(baby: Baby, settings: BabySettings, events: BabyEvent[], now = Date.now()): Scheduled[] {
  const visible = events.filter((e) => !e.deletedAt)
  const out: Scheduled[] = []
  const title = { en: baby.name, de: baby.name }

  // Timers that have probably been forgotten.
  for (const e of visible) {
    if (!e.isRunning || !TYPE[e.type]) continue
    const limit = e.type === 'sleep' ? SLEEP_LIMIT : FEED_LIMIT
    out.push({
      key: `timer:${e.id}`, kind: 'timer', fireAt: ms(e.startedAt) + limit, title,
      body: bothWith(e.type === 'sleep' ? 'The {type} timer has been running for {h} hours. Forgot to stop it?'
        : 'The {type} timer has been running for over an hour. Forgot to stop it?', TYPE[e.type]!, 'type', { h: limit / H }),
    })
  }

  // Feed due.
  if (settings.feedReminderH) {
    const last = visible.filter((e) => isFeed(e.type)).sort((a, b) => ms(b.startedAt) - ms(a.startedAt))[0]
    const feeding = visible.some((e) => e.isRunning && e.type === 'breastfeed')
    if (last && !feeding) {
      out.push({
        key: `feed:${last.id}:${settings.feedReminderH}`, kind: 'feed', fireAt: ms(last.startedAt) + settings.feedReminderH * H, title,
        body: both('The last feed was {h} hours ago.', { h: fmtH(settings.feedReminderH) }),
      })
    }
  }

  // Next medication dose possible.
  for (const def of settings.medications) {
    if (!def.remind) continue
    const s = medStatus(def, visible, now)
    if (!s.last || s.nextAt == null || now - ms(s.last.startedAt) > 2 * DAY) continue
    out.push({
      key: `med:${def.id}:${s.last.id}`, kind: 'medication', fireAt: s.nextAt, title,
      body: both('{name}: the next dose is possible now, if needed.', { name: def.name }),
    })
  }

  // Check-ups: two weeks ahead (to book the appointment) and when the window opens. Vaccinations on the due day.
  for (const x of examSchedule(baby.birthDate, visible, now)) {
    if (x.state === 'done' || x.state === 'missed') continue
    out.push({ key: `exam:${x.exam}:book`, kind: 'checkup', fireAt: x.from - 14 * DAY + MORNING, title, body: both('The {exam} check-up is in two weeks. Time to book the appointment.', { exam: x.exam }) })
    out.push({ key: `exam:${x.exam}:open`, kind: 'checkup', fireAt: x.from + MORNING, title, body: both('The {exam} check-up is due from today.', { exam: x.exam }) })
  }
  const due = new Map<number, number>()
  for (const d of doseSchedule(baby.birthDate, visible, now)) {
    if (d.state === 'done' || d.optional) continue
    due.set(d.dueAt, (due.get(d.dueAt) ?? 0) + 1)
  }
  for (const [dueAt, n] of due) {
    out.push({ key: `dose:${dueAt}`, kind: 'checkup', fireAt: dueAt + MORNING, title, body: n === 1
      ? both('A vaccination is due from today. Ask your paediatrician for an appointment.')
      : both('{n} vaccinations are due from today. Ask your paediatrician for an appointment.', { n }) })
  }

  return out
    .filter((s) => s.fireAt >= now - GRACE && s.fireAt <= now + HORIZON)
    .sort((a, b) => a.fireAt - b.fireAt || a.key.localeCompare(b.key))
}
