// Scheduled jobs, called by pg_cron (supabase/cron.sql) with the shared secret in `x-cron-secret`.
//
//   ?task=reminders  every 5 minutes: sends due rows of scheduled_notifications (kept up to date by the app)
//                    to every phone whose owner wants that kind and isn't in their quiet hours.
//   ?task=backup     nightly: writes a JSON backup per baby to Storage (backups/<baby id>/<date>.json, same
//                    format as Settings > Export, so it can be imported), keeps the last 30, and removes old
//                    reminders and error reports.
//
// Deploy: supabase functions deploy cron --no-verify-jwt
// Secrets: CRON_SECRET (any long random string) plus the VAPID_* secrets used by `notify`.

import { createClient } from 'npm:@supabase/supabase-js@2.45.4'
import webpush from 'npm:web-push@3.6.7'
import { logError } from '../_shared/errors.ts'
import { inQuietHours, wants, type NotifyKind } from '../_shared/prefs.ts'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** Reminders more than this late (e.g. the job didn't run) are dropped instead of arriving out of context. */
const STALE_MS = 2 * 3_600_000
const KEEP_BACKUPS = 30
const PAGE = 1000

// deno-lint-ignore no-explicit-any
type Admin = any

function equalSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET')
  if (!secret || !equalSecret(req.headers.get('x-cron-secret') ?? '', secret)) return json(401, { error: 'unauthorized' })
  const admin: Admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const task = new URL(req.url).searchParams.get('task')
  try {
    if (task === 'reminders') return json(200, await sendReminders(admin))
    if (task === 'backup') return json(200, await backupAll(admin))
    return json(400, { error: 'unknown task' })
  } catch (err) {
    await logError(admin, null, `cron ${task} failed`, err)
    return json(500, { error: (err as Error).message })
  }
})

// Reminders ------------------------------------------------------------------------------------

async function sendReminders(admin: Admin) {
  const now = Date.now()
  const { data: due, error } = await admin.from('scheduled_notifications').select('*')
    .is('sent_at', null).lte('fire_at', new Date(now).toISOString()).order('fire_at').limit(200)
  if (error) throw error
  if (!due?.length) return { sent: 0 }

  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT')!, Deno.env.get('VAPID_PUBLIC_KEY')!, Deno.env.get('VAPID_PRIVATE_KEY')!)
  let sent = 0
  for (const n of due) {
    // Mark first: a slow or failing push must never make the same reminder go out twice, and a run that
    // overlaps this one skips rows it didn't claim.
    const { data: claimed } = await admin.from('scheduled_notifications').update({ sent_at: new Date().toISOString() })
      .eq('baby_id', n.baby_id).eq('key', n.key).is('sent_at', null).select('key')
    if (!claimed?.length || now - Date.parse(n.fire_at) > STALE_MS) continue

    const [{ data: members }, { data: subs }] = await Promise.all([
      admin.from('members').select('user_id, prefs').eq('baby_id', n.baby_id),
      admin.from('push_subscriptions').select('*').eq('baby_id', n.baby_id),
    ])
    const prefs = new Map<string, Record<string, unknown>>((members ?? []).map((m: { user_id: string; prefs: Record<string, unknown> }) => [m.user_id, m.prefs]))
    for (const s of subs ?? []) {
      if (!prefs.has(s.user_id)) continue
      const p = prefs.get(s.user_id)
      if (!wants(p, n.kind as NotifyKind) || inQuietHours(p, now)) continue
      const lang = s.lang === 'de' ? 'de' : 'en'
      const payload = JSON.stringify({ title: n.title?.[lang] ?? n.title?.en ?? 'Lausemaus', body: n.body?.[lang] ?? n.body?.en ?? '', tag: `${n.baby_id}:${n.key}` })
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: 'high' })
        sent++
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode
        if (status === 404 || status === 410) await admin.from('push_subscriptions').delete().eq('endpoint', s.endpoint)
        else await logError(admin, n.baby_id, `Reminder push failed (${status ?? 'no status'})`, err)
      }
    }
  }
  return { due: due.length, sent }
}

// Backups --------------------------------------------------------------------------------------

async function all(admin: Admin, table: string, babyId: string, order: string) {
  const rows: Record<string, unknown>[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin.from(table).select('*').eq('baby_id', babyId).order(order).range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...data)
    if (data.length < PAGE) return rows
  }
}

// Same shape as src/domain/backup.ts (schema version 1), mapped like src/data/rows.ts.
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>
const event = (r: Row) => ({
  id: r.id, babyId: r.baby_id, type: r.type, startedAt: r.started_at, endedAt: r.ended_at, isRunning: r.is_running,
  timeZoneId: r.time_zone_id, amountMl: Number(r.amount_ml) || 0, payload: r.payload ?? {}, payloadVersion: r.payload_version,
  note: r.note, createdAt: r.created_at, createdBy: r.created_by, updatedAt: r.updated_at, updatedBy: r.updated_by,
  deletedAt: r.deleted_at, deletedBy: r.deleted_by,
})
const revision = (r: Row) => ({ id: r.id, eventId: r.event_id, babyId: r.baby_id, action: r.action, at: r.at, by: r.by, reason: r.reason, snapshot: r.snapshot })
const member = (r: Row) => ({
  babyId: r.baby_id, userId: r.user_id, displayName: r.display_name, initials: r.initials, colorIndex: r.color_index,
  role: r.role, joinedAt: r.joined_at, prefs: r.prefs ?? {},
})

async function backupAll(admin: Admin) {
  const { data: babies, error } = await admin.from('babies').select('*')
  if (error) throw error
  const date = new Date().toISOString().slice(0, 10)
  let ok = 0
  for (const b of babies ?? []) {
    try {
      const [members, events, revisions] = await Promise.all([
        all(admin, 'members', b.id, 'joined_at'), all(admin, 'events', b.id, 'started_at'), all(admin, 'event_revisions', b.id, 'at'),
      ])
      const file = {
        schemaVersion: 1, exportedAt: new Date().toISOString(), exportedBy: 'server',
        baby: { id: b.id, name: b.name, birthDate: b.birth_date, sex: b.sex, createdAt: b.created_at, settings: b.settings ?? {} },
        caregivers: members.map(member), events: events.map(event), revisions: revisions.map(revision),
      }
      const body = new Blob([JSON.stringify(file)], { type: 'application/json' })
      const up = await admin.storage.from('backups').upload(`${b.id}/${date}.json`, body, { upsert: true, contentType: 'application/json' })
      if (up.error) throw up.error
      const { data: list } = await admin.storage.from('backups').list(b.id, { limit: 1000, sortBy: { column: 'name', order: 'desc' } })
      const old = (list ?? []).slice(KEEP_BACKUPS).map((f: { name: string }) => `${b.id}/${f.name}`)
      if (old.length) await admin.storage.from('backups').remove(old)
      ok++
    } catch (err) {
      await logError(admin, b.id, 'Nightly backup failed', err)
    }
  }

  const removed = await removeOrphanedBackups(admin)

  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString()
  await admin.from('scheduled_notifications').delete().not('sent_at', 'is', null).lt('fire_at', weekAgo)
  await admin.from('error_reports').delete().lt('created_at', new Date(Date.now() - 90 * 86_400_000).toISOString())
  return { babies: babies?.length ?? 0, backedUp: ok, removedBackupsOf: removed }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Deletes the backups of babies that no longer exist (the last caregiver left or deleted their account), so
 * deleting really deletes everything. Each folder's baby is looked up on its own before anything is removed:
 * a failed lookup skips the folder rather than risk deleting the backups of a baby that still exists.
 */
async function removeOrphanedBackups(admin: Admin): Promise<number> {
  const folders: string[] = []
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await admin.storage.from('backups').list('', { limit: PAGE, offset })
    if (error) throw error
    folders.push(...data.map((f: { name: string }) => f.name).filter((n: string) => UUID.test(n)))
    if (data.length < PAGE) break
  }
  let removed = 0
  for (const id of folders) {
    const { data: baby, error } = await admin.from('babies').select('id').eq('id', id).maybeSingle()
    if (error || baby) continue
    const { data: files, error: listError } = await admin.storage.from('backups').list(id, { limit: PAGE })
    if (listError || !files?.length) continue
    const { error: removeError } = await admin.storage.from('backups').remove(files.map((f: { name: string }) => `${id}/${f.name}`))
    if (removeError) await logError(admin, null, 'Removing backups of a deleted baby failed', removeError)
    else removed++
  }
  return removed
}
