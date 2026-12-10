// Local-first sync store for one baby.
//
// - Every change is applied to memory at once, cached in IndexedDB, and queued in an outbox.
// - The outbox is flushed with idempotent upserts (ids are generated on the phone), so retrying is safe.
// - Changes from the other phone are pulled by the server's `server_updated_at` cursor: on realtime
//   notifications, when the app comes to the foreground, and every 30 seconds.
// - A pulled row never overwrites a local row that still has unsent changes.

import { clear, get, set } from 'idb-keyval'
import type { RealtimeChannel } from '@supabase/supabase-js'
import type { Ctx, Mutation } from '../domain/mutations'
import { findDuplicates, pairKey } from '../domain/rules'
import type { Baby, BabyEvent, Member, Revision } from '../domain/types'
import { babyFromRow, eventFromRow, eventToRow, memberFromRow, revisionFromRow, revisionToRow } from './rows'
import { reportError } from './errors'
import { notifyPartner } from './push'
import { supabase } from './supabase'

type Op = { kind: 'event'; row: BabyEvent } | { kind: 'revision'; row: Revision }

interface Persisted {
  baby: Baby
  members: Member[]
  events: BabyEvent[]
  revisions: Revision[]
  outbox: Op[]
  cursorE: string | null
  cursorR: string | null
  lastSync: number | null
}

export interface SyncStatus {
  online: boolean
  syncing: boolean
  pending: number
  lastSync: number | null
  error: string | null
}

export interface Snapshot {
  baby: Baby
  members: Member[]
  /** All events including deleted ones, newest first. */
  events: BabyEvent[]
  revisionsByEvent: Map<string, Revision[]>
  /** Pairs logged by both phones that look like the same thing. */
  duplicates: [BabyEvent, BabyEvent][]
  status: SyncStatus
}

const PAGE = 1000
/** Rows can commit slightly out of cursor order; re-reading a short overlap is harmless (upserts). */
const OVERLAP_MS = 30_000
const DISMISSED_KEY = 'babylog:dismissedDuplicates'

const dismissed = (): Set<string> => {
  try { return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]')) } catch { return new Set() }
}

export class Store {
  private events = new Map<string, BabyEvent>()
  private revisions = new Map<string, Revision>()
  private outbox: Op[] = []
  private cursorE: string | null = null
  private cursorR: string | null = null
  private dupes: [string, string][] = []
  private status: SyncStatus = { online: navigator.onLine, syncing: false, pending: 0, lastSync: null, error: null }
  private listeners = new Set<() => void>()
  private snap!: Snapshot
  private channel: RealtimeChannel | null = null
  private interval = 0
  private running: Promise<void> | null = null
  private again = false
  private stopped = false
  private generation = 0

  /** `onRemoved` is called when this person is no longer a caregiver of the baby (removed by the owner). */
  constructor(public baby: Baby, public me: Member, public members: Member[], private onRemoved?: () => void) {
    this.rebuild()
  }

  private get key() { return `babylog:store:${this.baby.id}` }

  ctx(now?: number): Ctx {
    return { babyId: this.baby.id, me: this.me.userId, now }
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }

  getSnapshot = () => this.snap

  event(id: string): BabyEvent | undefined {
    return this.events.get(id)
  }

  member(userId: string | null): Member | undefined {
    return this.members.find((m) => m.userId === userId)
  }

  // Lifecycle ----------------------------------------------------------------------------------

  async start() {
    const gen = ++this.generation
    this.stopped = false
    const saved = await get<Persisted>(this.key).catch(() => undefined)
    if (gen !== this.generation) return // stopped meanwhile (React StrictMode mounts twice)
    if (saved) {
      saved.events.forEach((e) => this.events.set(e.id, e))
      saved.revisions.forEach((r) => this.revisions.set(r.id, r))
      this.outbox = saved.outbox
      this.cursorE = saved.cursorE
      this.cursorR = saved.cursorR
      this.status.lastSync = saved.lastSync
    }
    this.emit()
    window.addEventListener('online', this.onOnline)
    window.addEventListener('offline', this.onOffline)
    document.addEventListener('visibilitychange', this.onVisible)
    this.interval = window.setInterval(() => this.sync(), 30_000)
    this.channel = supabase.channel(`baby:${this.baby.id}`)
    for (const table of ['events', 'event_revisions', 'members'])
      this.channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `baby_id=eq.${this.baby.id}` }, () => this.sync())
    this.channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'babies', filter: `id=eq.${this.baby.id}` }, () => this.sync())
    this.channel.subscribe()
    await this.sync()
  }

  stop() {
    this.generation++
    this.stopped = true
    window.removeEventListener('online', this.onOnline)
    window.removeEventListener('offline', this.onOffline)
    document.removeEventListener('visibilitychange', this.onVisible)
    clearInterval(this.interval)
    if (this.channel) supabase.removeChannel(this.channel)
  }

  /** Removes everything cached on this device (used on sign-out). */
  async forget() {
    this.stop()
    await clear().catch(() => {})
  }

  private onOnline = () => { this.status.online = true; this.emit(); this.sync() }
  private onOffline = () => { this.status.online = false; this.emit() }
  private onVisible = () => { if (document.visibilityState === 'visible') this.sync() }

  // Local changes ------------------------------------------------------------------------------

  apply(m: Mutation | null) {
    if (!m) return
    for (const e of m.events) { this.events.set(e.id, e); this.outbox.push({ kind: 'event', row: e }) }
    for (const r of m.revisions) { this.revisions.set(r.id, r); this.outbox.push({ kind: 'revision', row: r }) }
    this.dupes = this.dupes.filter(([a, b]) => !m.events.some((e) => e.deletedAt && (e.id === a || e.id === b)))
    this.persist()
    this.emit()
    this.sync()
  }

  dismissDuplicate(a: string, b: string) {
    const set = dismissed()
    set.add(pairKey(a, b))
    try { localStorage.setItem(DISMISSED_KEY, JSON.stringify([...set])) } catch { /* private mode */ }
    this.dupes = this.dupes.filter(([x, y]) => pairKey(x, y) !== pairKey(a, b))
    this.emit()
  }

  setMembers(members: Member[]) {
    this.members = members
    this.me = members.find((m) => m.userId === this.me.userId) ?? this.me
    this.persist()
    this.emit()
  }

  setBaby(baby: Baby) {
    this.baby = baby
    this.persist()
    this.emit()
  }

  // Sync ---------------------------------------------------------------------------------------

  /** Flushes the outbox, then pulls. Calls while a sync is running queue exactly one more pass. */
  sync(): Promise<void> {
    if (this.stopped) return Promise.resolve()
    if (this.running) { this.again = true; return this.running }
    this.running = (async () => {
      do {
        this.again = false
        this.status.syncing = true
        this.emit()
        try {
          await this.flush()
          await this.pull()
          this.status.error = null
          this.status.lastSync = Date.now()
        } catch (err) {
          this.status.error = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err)
          reportError('sync', err)
        }
        this.status.syncing = false
        this.persist()
        this.emit()
      } while (this.again && !this.status.error)
      this.running = null
    })()
    return this.running
  }

  private async flush() {
    if (!this.outbox.length) return
    const batch = this.outbox.slice()
    const latest = new Map<string, BabyEvent>()
    const revs: Revision[] = []
    for (const op of batch) {
      if (op.kind === 'event') latest.set(op.row.id, op.row)
      else revs.push(op.row)
    }
    if (latest.size) {
      const { error } = await supabase.from('events').upsert([...latest.values()].map(eventToRow), { onConflict: 'id' })
      if (error) throw error
    }
    if (revs.length) {
      const { error } = await supabase.from('event_revisions').upsert(revs.map(revisionToRow), { onConflict: 'id', ignoreDuplicates: true })
      if (error) throw error
    }
    this.outbox = this.outbox.filter((op) => !batch.includes(op))
    this.persist()
    // New entries and stopped timers from this phone, uploaded just now: tell the partner.
    const recent = Date.now() - 2 * 3_600_000
    notifyPartner(revs
      .filter((r) => r.by === this.me.userId && (r.action === 'created' || r.action === 'timerStopped') && Date.parse(r.at) > recent)
      .map((r) => ({ eventId: r.eventId, action: r.action as 'created' | 'timerStopped' })))
  }

  private async pull() {
    const firstLoad = this.cursorE === null
    const pending = new Set(this.outbox.filter((o) => o.kind === 'event').map((o) => o.row.id))
    const fresh: BabyEvent[] = []

    this.cursorE = await this.pullTable('events', this.cursorE, (row) => {
      const e = eventFromRow(row)
      if (pending.has(e.id)) return
      if (!this.events.has(e.id)) fresh.push(e)
      this.events.set(e.id, e)
    })
    this.cursorR = await this.pullTable('event_revisions', this.cursorR, (row) => {
      const r = revisionFromRow(row)
      this.revisions.set(r.id, r)
    })

    const [members, baby] = await Promise.all([
      supabase.from('members').select('*').eq('baby_id', this.baby.id).order('joined_at'),
      supabase.from('babies').select('*').eq('id', this.baby.id).single(),
    ])
    if (!members.error && !members.data.some((r) => r.user_id === this.me.userId)) {
      // Row-level security hides everything once we're no longer a member.
      this.stop()
      this.onRemoved?.()
      return
    }
    if (!members.error) this.setMembers(members.data.map(memberFromRow))
    if (!baby.error && baby.data) this.baby = babyFromRow(baby.data)

    if (!firstLoad) this.detectDuplicates(fresh)
  }

  private async pullTable(table: 'events' | 'event_revisions', cursor: string | null, apply: (row: Record<string, unknown>) => void) {
    let from = cursor ? new Date(Date.parse(cursor) - OVERLAP_MS).toISOString() : null
    let max = cursor
    for (;;) {
      let q = supabase.from(table).select('*').eq('baby_id', this.baby.id).order('server_updated_at').limit(PAGE)
      if (from) q = q.gt('server_updated_at', from)
      const { data, error } = await q
      if (error) throw error
      for (const row of data) apply(row)
      if (data.length) {
        const last = data[data.length - 1].server_updated_at as string
        from = last
        if (!max || Date.parse(last) > Date.parse(max)) max = last
      }
      if (data.length < PAGE) return max
    }
  }

  /** New events from the other phone that match one of mine (two people logged the same thing). */
  private detectDuplicates(fresh: BabyEvent[]) {
    const skip = dismissed()
    const mine = [...this.events.values()].filter((e) => !e.deletedAt && e.createdBy === this.me.userId)
    for (const e of fresh) {
      if (e.deletedAt || e.createdBy === this.me.userId) continue
      const match = findDuplicates(e, mine)[0]
      if (!match) continue
      const key = pairKey(e.id, match.existing.id)
      if (skip.has(key) || this.dupes.some(([a, b]) => pairKey(a, b) === key)) continue
      this.dupes.push([match.existing.id, e.id])
    }
  }

  // Snapshot -----------------------------------------------------------------------------------

  private persist() {
    const data: Persisted = {
      baby: this.baby, members: this.members, events: [...this.events.values()], revisions: [...this.revisions.values()],
      outbox: this.outbox, cursorE: this.cursorE, cursorR: this.cursorR, lastSync: this.status.lastSync,
    }
    set(this.key, data).catch(() => {})
  }

  private rebuild() {
    const events = [...this.events.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    const revisionsByEvent = new Map<string, Revision[]>()
    for (const r of this.revisions.values()) {
      const list = revisionsByEvent.get(r.eventId) ?? []
      list.push(r)
      revisionsByEvent.set(r.eventId, list)
    }
    for (const list of revisionsByEvent.values()) list.sort((a, b) => a.at.localeCompare(b.at))
    const duplicates = this.dupes
      .map(([a, b]) => [this.events.get(a), this.events.get(b)] as const)
      .filter((p): p is [BabyEvent, BabyEvent] => !!p[0] && !!p[1] && !p[0].deletedAt && !p[1].deletedAt)
    this.snap = {
      baby: this.baby, members: this.members, events, revisionsByEvent, duplicates,
      status: { ...this.status, pending: this.outbox.length },
    }
  }

  private emit() {
    this.rebuild()
    this.listeners.forEach((fn) => fn())
  }
}
