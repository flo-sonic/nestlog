// Partner notifications: "Anna started a feed".
//
// Called by the app right after it has uploaded new entries ({ items: [{ eventId, action }] }). Sends a
// Web Push to every phone of the *other* caregivers of that baby. The caller must be a member and the
// author of the change; entries older than 2 hours (uploaded late after being offline) are skipped, as are
// people who turned partner activity off or are in their quiet hours (members.prefs).
//
// Deploy: supabase functions deploy notify
// Secrets: supabase secrets set VAPID_PUBLIC_KEY=… VAPID_PRIVATE_KEY=… VAPID_SUBJECT=mailto:you@example.com

import { createClient } from 'npm:@supabase/supabase-js@2.45.4'
import webpush from 'npm:web-push@3.6.7'
import { logError } from '../_shared/errors.ts'
import { inQuietHours, wants } from '../_shared/prefs.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type Lang = 'en' | 'de'
type Action = 'created' | 'timerStopped'

const TYPES: Record<Lang, Record<string, string>> = {
  en: {
    sleep: 'a sleep', breastfeed: 'a breastfeed', bottle: 'a bottle', solids: 'solids', pump: 'pumping', diaper: 'a diaper change',
    growth: 'a measurement', medication: 'medication', temperature: 'a temperature', note: 'a note', vaccination: 'a vaccination', checkup: 'a check-up',
    symptom: 'symptoms', milestone: 'a milestone', tooth: 'a new tooth',
  },
  de: {
    sleep: 'Schlaf', breastfeed: 'Stillen', bottle: 'eine Flasche', solids: 'Beikost', pump: 'Abpumpen', diaper: 'eine Windel',
    growth: 'eine Messung', medication: 'ein Medikament', temperature: 'eine Temperatur', note: 'eine Notiz', vaccination: 'eine Impfung', checkup: 'eine U-Untersuchung',
    symptom: 'Symptome', milestone: 'einen Meilenstein', tooth: 'einen neuen Zahn',
  },
}

function message(lang: Lang, who: string, type: string, action: Action, running: boolean, amountMl: number): string {
  const what = TYPES[lang][type] ?? type
  if (lang === 'de') {
    if (action === 'timerStopped') return type === 'sleep' ? `${who}: Baby ist aufgewacht` : `${who} hat ${what} beendet`
    if (running) return type === 'sleep' ? `${who}: Baby schläft` : type === 'breastfeed' ? `${who} hat mit dem Stillen begonnen` : `${who} hat ${what} gestartet`
    return type === 'bottle' && amountMl ? `${who} hat eine Flasche (${amountMl} ml) eingetragen` : `${who} hat ${what} eingetragen`
  }
  if (action === 'timerStopped') return type === 'sleep' ? `${who}: baby woke up` : `${who} finished ${what}`
  if (running) return type === 'sleep' ? `${who}: baby fell asleep` : type === 'breastfeed' ? `${who} started a feed` : `${who} started ${what}`
  return type === 'bottle' && amountMl ? `${who} logged a bottle (${amountMl} ml)` : `${who} logged ${what}`
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'POST only' })

  const url = Deno.env.get('SUPABASE_URL')!
  const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const { data: { user } } = await caller.auth.getUser()
  if (!user) return json(401, { error: 'not signed in' })

  const { items } = await req.json().catch(() => ({ items: null })) as { items: { eventId: string; action: Action }[] | null }
  if (!Array.isArray(items) || !items.length || items.length > 50) return json(400, { error: 'items required' })

  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT')!, Deno.env.get('VAPID_PUBLIC_KEY')!, Deno.env.get('VAPID_PRIVATE_KEY')!)
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  let sent = 0

  for (const { eventId, action } of items) {
    if (action !== 'created' && action !== 'timerStopped') continue
    const { data: e } = await admin.from('events').select('*').eq('id', eventId).maybeSingle()
    if (!e || e.deleted_at || e.updated_by !== user.id) continue
    const changedAt = Date.parse(action === 'created' ? e.created_at : e.updated_at)
    if (Date.now() - changedAt > 2 * 3_600_000) continue

    const [{ data: members }, { data: baby }, { data: subs }] = await Promise.all([
      admin.from('members').select('user_id, display_name, prefs').eq('baby_id', e.baby_id),
      admin.from('babies').select('name').eq('id', e.baby_id).single(),
      admin.from('push_subscriptions').select('*').eq('baby_id', e.baby_id).neq('user_id', user.id),
    ])
    const who = members?.find((m) => m.user_id === user.id)
    if (!who || !subs?.length) continue

    await Promise.all(subs.map(async (s) => {
      const them = members?.find((m) => m.user_id === s.user_id)
      if (!them || !wants(them.prefs, 'partner') || inQuietHours(them.prefs)) return
      const payload = JSON.stringify({
        title: baby?.name ?? 'Lausemaus',
        body: message(s.lang as Lang, who.display_name, e.type, action, e.is_running, Math.round(Number(e.amount_ml) || 0)),
        tag: `${e.id}:${action}`,
      })
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: 'high' })
        sent++
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode
        if (status === 404 || status === 410) await admin.from('push_subscriptions').delete().eq('endpoint', s.endpoint)
        else await logError(admin, e.baby_id, `Partner notification failed (${status ?? 'no status'})`, err)
      }
    }))
  }
  return json(200, { sent })
})
