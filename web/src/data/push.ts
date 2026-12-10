// Partner notifications via Web Push. On iPhone this needs iOS 16.4+ and the app added to the Home Screen.
// The server side is supabase/functions/notify; subscriptions live in push_subscriptions (0003_push.sql).

import { lang } from '../i18n'
import { reportError } from './errors'
import { supabase } from './supabase'

const VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined

export type PushState = 'unconfigured' | 'unsupported' | 'denied' | 'off' | 'on'

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** Whether this deployment has a VAPID key, i.e. the notify function is set up. */
export const pushConfigured = Boolean(VAPID)

export async function pushState(): Promise<PushState> {
  if (!VAPID) return 'unconfigured'
  if (!supported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  return sub && Notification.permission === 'granted' ? 'on' : 'off'
}

const key = (b64: string) => {
  const raw = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

/** Must be called from a tap (iOS only shows the permission prompt for a user gesture). */
export async function enablePush(babyId: string): Promise<PushState> {
  if (!VAPID || !supported()) return pushState()
  if ((await Notification.requestPermission()) !== 'granted') return pushState()
  const reg = await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(VAPID) }))
  const j = sub.toJSON()
  const { error } = await supabase.from('push_subscriptions').upsert({
    endpoint: sub.endpoint, baby_id: babyId, p256dh: j.keys!.p256dh, auth: j.keys!.auth,
    lang,
  }, { onConflict: 'endpoint' })
  if (error) throw error
  return 'on'
}

export async function disablePush(): Promise<void> {
  if (!supported()) return
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()
  if (!sub) return
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
  await sub.unsubscribe()
}

/** Asks the server to tell the partner about entries this phone just uploaded. Best effort. */
export function notifyPartner(items: { eventId: string; action: 'created' | 'timerStopped' }[]): void {
  if (!VAPID || !items.length) return
  supabase.functions.invoke('notify', { body: { items } }).then(({ error }) => { if (error) reportError('push', error) }, (err) => reportError('push', err))
}
