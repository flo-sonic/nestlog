// Error reporting: problems on either phone (crashes, failed syncs, notifications that couldn't be sent or
// scheduled) are written to `error_reports`, together with those from the edge functions, and listed under
// Settings > Problems. Reports wait on the phone while offline. Connection drops aren't reported: they're
// expected on a phone and show in the sync icon instead.

import { supabase } from './supabase'

export type ErrorSource = 'app' | 'sync' | 'push' | 'reminders'

interface Pending { baby_id: string | null; source: ErrorSource; message: string; detail: string | null; user_agent: string; at: string }

export interface ErrorReport {
  id: string
  userId: string | null
  source: ErrorSource | 'server'
  message: string
  detail: string | null
  createdAt: string
}

const KEY = 'babylog:pendingErrors'
const MAX_PENDING = 20
/** The same problem from the same place is reported at most once in this time. */
const REPEAT_MS = 10 * 60_000

let babyId: string | null = null
const lastSeen = new Map<string, number>()
let flushing = false

const load = (): Pending[] => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] }
}
const save = (list: Pending[]) => {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX_PENDING))) } catch { /* private mode */ }
}

export function setErrorContext(id: string | null) {
  babyId = id
}

function messageOf(err: unknown): string {
  if (err instanceof Error) return err.message || err.name
  if (typeof err === 'string') return err
  const m = (err as { message?: unknown })?.message
  return typeof m === 'string' ? m : JSON.stringify(err) ?? String(err)
}

export const isConnectionError = (message: string) =>
  /failed to fetch|load failed|networkerror|network request failed|the internet connection appears to be offline|fetch failed/i.test(message)

export function reportError(source: ErrorSource, err: unknown, detail?: string) {
  const message = messageOf(err).slice(0, 1000)
  if (!message || (typeof navigator !== 'undefined' && !navigator.onLine) || isConnectionError(message)) return
  const key = `${source}|${message}`
  const now = Date.now()
  if (now - (lastSeen.get(key) ?? 0) < REPEAT_MS) return
  lastSeen.set(key, now)
  const stack = err instanceof Error ? err.stack ?? null : null
  save([...load(), {
    baby_id: babyId, source, message,
    detail: [detail, stack].filter(Boolean).join('\n').slice(0, 4000) || null,
    user_agent: navigator.userAgent.slice(0, 300), at: new Date(now).toISOString(),
  }])
  void flushErrors()
}

/** Uploads waiting reports. Failures stay queued and are never reported themselves. */
export async function flushErrors() {
  if (flushing || !navigator.onLine) return
  const list = load()
  if (!list.length) return
  flushing = true
  try {
    const { data } = await supabase.auth.getSession()
    if (!data.session) return
    const { error } = await supabase.from('error_reports').insert(list.map(({ at, ...r }) => ({ ...r, created_at: at })))
    if (!error) save(load().slice(list.length))
  } catch { /* try again later */ } finally {
    flushing = false
  }
}

/** Crashes and unhandled promise rejections anywhere in the app. */
export function installErrorHandlers() {
  window.addEventListener('error', (e) => reportError('app', e.error ?? e.message, e.filename ? `${e.filename}:${e.lineno}:${e.colno}` : undefined))
  window.addEventListener('unhandledrejection', (e) => reportError('app', e.reason))
  window.addEventListener('online', () => void flushErrors())
}

/** Settings > Problems shows only this many recent days (the server keeps reports longer). */
const PROBLEM_DAYS = 7
const shownSince = () => new Date(Date.now() - PROBLEM_DAYS * 86_400_000).toISOString()

export async function recentErrors(babyId: string): Promise<ErrorReport[]> {
  const { data, error } = await supabase.from('error_reports').select('id, user_id, source, message, detail, created_at')
    .eq('baby_id', babyId).gt('created_at', shownSince())
    .order('created_at', { ascending: false }).limit(50)
  if (error) throw error
  return data.map((r) => ({ id: r.id, userId: r.user_id, source: r.source, message: r.message, detail: r.detail, createdAt: r.created_at }))
}

/** Number of reports since `since` that Settings > Problems would list, for the dot on the Settings tab. */
export async function errorCountSince(babyId: string, since: string): Promise<number> {
  const floor = shownSince()
  const from = since > floor ? since : floor
  const { count, error } = await supabase.from('error_reports').select('id', { count: 'exact', head: true })
    .eq('baby_id', babyId).gt('created_at', from)
  if (error) throw error
  return count ?? 0
}
