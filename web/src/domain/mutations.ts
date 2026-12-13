// Every change to events goes through these pure functions. Each one stamps the author and produces a
// revision holding the state before the change, so nothing is ever lost by mistake.

import { clipPauses, readBreastfeed, readSleep, otherSide, lastSide, type Side } from './payloads'
import { DomainError, PAYLOAD_VERSION, iso, ms, isTimed, type BabyEvent, type EventType, type Revision, type RevisionAction } from './types'

export interface Mutation {
  events: BabyEvent[]
  revisions: Revision[]
}

export interface Ctx {
  babyId: string
  me: string
  now?: number
  newId?: () => string
  timeZoneId?: string
}

const uuid = () => crypto.randomUUID()

export function revision(action: RevisionAction, before: BabyEvent, ctx: Ctx, reason: string | null = null): Revision {
  return {
    id: (ctx.newId ?? uuid)(),
    eventId: before.id,
    babyId: before.babyId,
    action,
    at: iso(ctx.now ?? Date.now()),
    by: ctx.me,
    reason,
    snapshot: structuredClone(before),
  }
}

function stamped(e: BabyEvent, ctx: Ctx): BabyEvent {
  return { ...e, updatedAt: iso(ctx.now ?? Date.now()), updatedBy: ctx.me }
}

export interface LogInput {
  type: EventType
  startedAt: number
  endedAt?: number | null
  amountMl?: number
  payload: object
  note?: string | null
  id?: string
}

export function newEvent(input: LogInput, ctx: Ctx, running = false): BabyEvent {
  const now = iso(ctx.now ?? Date.now())
  const note = input.note?.trim() || null
  return {
    id: input.id ?? (ctx.newId ?? uuid)(),
    babyId: ctx.babyId,
    type: input.type,
    startedAt: iso(input.startedAt),
    endedAt: input.endedAt != null ? iso(Math.max(input.endedAt, input.startedAt)) : null,
    isRunning: running,
    timeZoneId: ctx.timeZoneId ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    amountMl: input.amountMl ?? 0,
    payload: { ...input.payload },
    payloadVersion: PAYLOAD_VERSION,
    note,
    createdAt: now,
    createdBy: ctx.me,
    updatedAt: now,
    updatedBy: ctx.me,
    deletedAt: null,
    deletedBy: null,
  }
}

/** Logs a point event, or a finished timed event when `endedAt` is given. */
export function logEvent(input: LogInput, ctx: Ctx): Mutation {
  const e = newEvent(input, ctx)
  return { events: [e], revisions: [revision('created', e, ctx)] }
}

/**
 * Starts a timer. Throws `timerAlreadyRunning` if one of the same type runs (one per type), unless
 * `replacing` is set, in which case the running one is stopped at the new start first.
 */
export function startTimer(input: LogInput, visible: BabyEvent[], ctx: Ctx, replacing = false): Mutation {
  if (!isTimed(input.type)) throw new DomainError('notATimer', `${input.type} is not a timer`)
  const running = visible.filter((e) => e.isRunning && !e.deletedAt && e.type === input.type)
  const out: Mutation = { events: [], revisions: [] }
  if (running.length) {
    if (!replacing) throw new DomainError('timerAlreadyRunning', `${input.type} is already running`)
    for (const r of running) {
      const m = stopTimer(r, input.startedAt, ctx)!
      out.events.push(...m.events)
      out.revisions.push(...m.revisions)
    }
  }
  const e = newEvent(input, ctx, true)
  out.events.push(e)
  out.revisions.push(revision('created', e, ctx))
  return out
}

export function startBreastfeed(side: Side, at: number, visible: BabyEvent[], ctx: Ctx, replacing = false): Mutation {
  return startTimer({ type: 'breastfeed', startedAt: at, payload: { segments: [{ side, start: iso(at), end: null }] } },
    visible, ctx, replacing)
}

/** Stops a running timer; either parent can stop any timer. Returns null if it is already stopped. */
export function stopTimer(e: BabyEvent, at: number, ctx: Ctx): Mutation | null {
  if (!e.isRunning) return null
  const end = Math.max(at, ms(e.startedAt))
  let next: BabyEvent = { ...e, endedAt: iso(end), isRunning: false }
  if (e.type === 'breastfeed') {
    const p = readBreastfeed(e.payload)
    const last = p.segments.at(-1)
    if (last && !last.end) last.end = iso(Math.max(end, ms(last.start)))
    next = { ...next, payload: { ...p } }
  }
  if (e.type === 'sleep') {
    const p = readSleep(e.payload)
    // Stopped during a waking: the baby has been awake since it began, so that's when the sleep ended.
    const open = p.pauses.find((x) => !x.end)
    const sleepEnd = open ? Math.max(ms(e.startedAt), Math.min(end, ms(open.start))) : end
    next = { ...next, endedAt: iso(sleepEnd), payload: { ...p, pauses: clipPauses(p.pauses, ms(e.startedAt), sleepEnd) } }
  }
  return { events: [stamped(next, ctx)], revisions: [revision('timerStopped', e, ctx)] }
}

/** A waking this short when the baby is back asleep was a mistap and is dropped. */
export const MIN_PAUSE = 60_000

/**
 * A brief waking (a night feed, a cry): the sleep timer keeps running, but the time until `resumeSleep` doesn't
 * count as sleep. Returns null if the baby is already awake.
 */
export function pauseSleep(e: BabyEvent, at: number, ctx: Ctx): Mutation | null {
  if (e.type !== 'sleep' || !e.isRunning) throw new DomainError('notATimer', 'not a running sleep')
  const p = readSleep(e.payload)
  if (p.pauses.some((x) => !x.end)) return null
  const last = p.pauses.at(-1)
  const start = Math.max(at, ms(e.startedAt), last?.end ? ms(last.end) : 0)
  const next = { ...e, payload: { ...p, pauses: [...p.pauses, { start: iso(start), end: null }] } }
  return { events: [stamped(next, ctx)], revisions: [revision('edited', e, ctx)] }
}

/** Back asleep after `pauseSleep`. Returns null if the baby isn't awake. */
export function resumeSleep(e: BabyEvent, at: number, ctx: Ctx): Mutation | null {
  if (e.type !== 'sleep' || !e.isRunning) throw new DomainError('notATimer', 'not a running sleep')
  const p = readSleep(e.payload)
  const open = p.pauses.find((x) => !x.end)
  if (!open) return null
  const end = Math.max(at, ms(open.start))
  const pauses = end - ms(open.start) < MIN_PAUSE
    ? p.pauses.filter((x) => x !== open)
    : p.pauses.map((x) => (x === open ? { ...x, end: iso(end) } : x))
  return { events: [stamped({ ...e, payload: { ...p, pauses } }, ctx)], revisions: [revision('edited', e, ctx)] }
}

/** Closes the current breastfeeding segment and opens one on the other side. */
export function switchSide(e: BabyEvent, at: number, ctx: Ctx): Mutation {
  if (e.type !== 'breastfeed' || !e.isRunning) throw new DomainError('notATimer', 'not a running feed')
  const p = readBreastfeed(e.payload)
  const last = p.segments.at(-1)
  const when = iso(Math.max(at, last ? ms(last.start) : ms(e.startedAt)))
  if (last) last.end = when
  p.segments.push({ side: otherSide(lastSide(p) ?? 'right'), start: when, end: null })
  return { events: [stamped({ ...e, payload: { ...p } }, ctx)], revisions: [revision('edited', e, ctx)] }
}

const CONTENT_FIELDS = ['type', 'startedAt', 'endedAt', 'isRunning', 'amountMl', 'payload', 'note', 'timeZoneId'] as const

/** Replaces the content fields of `old` with those of `next`. Returns null if nothing changed. */
export function updateEvent(old: BabyEvent, next: BabyEvent, ctx: Ctx): Mutation | null {
  const merged: BabyEvent = { ...old }
  let changed = false
  for (const f of CONTENT_FIELDS) {
    if (JSON.stringify(old[f]) !== JSON.stringify(next[f])) {
      ;(merged as unknown as Record<string, unknown>)[f] = structuredClone(next[f])
      changed = true
    }
  }
  if (!changed) return null
  merged.payloadVersion = PAYLOAD_VERSION
  return { events: [stamped(merged, ctx)], revisions: [revision('edited', old, ctx)] }
}

/** Writes an old revision's snapshot back as a new edit, so restoring is itself undoable. */
export function restoreVersion(current: BabyEvent, rev: Revision, ctx: Ctx): Mutation | null {
  if (!rev.snapshot) return null
  const target: BabyEvent = { ...current }
  for (const f of CONTENT_FIELDS) (target as unknown as Record<string, unknown>)[f] = structuredClone(rev.snapshot[f])
  return updateEvent(current, target, ctx)
}

export function softDelete(e: BabyEvent, ctx: Ctx, reason: string | null = null): Mutation | null {
  if (e.deletedAt) return null
  const next = stamped({ ...e, deletedAt: iso(ctx.now ?? Date.now()), deletedBy: ctx.me }, ctx)
  return { events: [next], revisions: [revision('deleted', e, ctx, reason)] }
}

export function restore(e: BabyEvent, ctx: Ctx): Mutation | null {
  if (!e.deletedAt) return null
  return { events: [stamped({ ...e, deletedAt: null, deletedBy: null }, ctx)], revisions: [revision('restored', e, ctx)] }
}

/** Resolves a duplicate pair by soft-deleting the later-created event (deterministic on both phones). */
export function mergeDuplicates(a: BabyEvent, b: BabyEvent, ctx: Ctx): Mutation | null {
  const ca = ms(a.createdAt), cb = ms(b.createdAt)
  const aFirst = ca !== cb ? ca < cb : a.id < b.id
  const [keep, remove] = aFirst ? [a, b] : [b, a]
  return softDelete(remove, ctx, `mergedDuplicateOf:${keep.id}`)
}
