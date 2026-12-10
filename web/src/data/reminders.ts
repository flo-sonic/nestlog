// Keeps the server's list of reminders (scheduled_notifications) in line with the app's data, so they arrive
// while the app is closed. The rules live in domain/schedule.ts; the `cron` edge function only sends due rows.

import { notificationSchedule } from '../domain/schedule'
import { readBabySettings } from '../domain/settings'
import type { Baby, BabyEvent } from '../domain/types'
import { reportError } from './errors'
import { pushConfigured } from './push'
import { supabase } from './supabase'

const lastSent = new Map<string, string>()

export async function syncReminders(baby: Baby, events: BabyEvent[], now = Date.now()): Promise<void> {
  if (!pushConfigured || !navigator.onLine) return
  const items = notificationSchedule(baby, readBabySettings(baby.settings), events, now).map((s) => ({
    key: s.key, kind: s.kind, fire_at: new Date(s.fireAt).toISOString(), title: s.title, body: s.body,
  }))
  const json = JSON.stringify(items)
  if (lastSent.get(baby.id) === json) return
  const { error } = await supabase.rpc('replace_notifications', { p_baby_id: baby.id, p_items: items })
  if (error) reportError('reminders', error)
  else lastSent.set(baby.id, json)
}
