import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { CalendarDays, CheckCircle2, Cloud, CloudAlert, CloudOff, HeartPulse, House, RefreshCw, Settings as SettingsIcon, TrendingUp, type LucideIcon } from 'lucide-react'
import { t } from '../i18n'
import { loadHousehold, type Household } from '../data/account'
import { errorCountSince, flushErrors, setErrorContext } from '../data/errors'
import { syncReminders } from '../data/reminders'
import { Store } from '../data/store'
import { configured, recoveryTokens, supabase } from '../data/supabase'
import type { LogInput } from '../domain/mutations'
import type { EventType } from '../domain/types'
import { Auth, NewPassword } from './Auth'
import { Checkups } from './Checkups'
import { Sheet } from './common'
import { StoreContext, UiContext, useNow, useSnapshot, useUi, type ConfirmOptions, type Tab, type Ui } from './context'
import { EventDetail } from './EventDetail'
import { EventForm } from './EventForm'
import { fmtAge, fmtAgo } from './format'
import { Onboarding } from './Onboarding'
import { Settings } from './Settings'
import { Timeline } from './Timeline'
import { Today } from './Today'
import { Trends } from './Trends'

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [household, setHousehold] = useState<Household | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  /** Opened from a password-reset email: ask for the new password before anything else. */
  const [recovering, setRecovering] = useState(!!recoveryTokens)
  const [linkError, setLinkError] = useState<string | null>(null)
  const reloadHousehold = useCallback(() => setReload((r) => r + 1), [])

  useEffect(() => {
    const init = recoveryTokens
      ? supabase.auth.setSession(recoveryTokens).then(({ data, error }) => {
        if (error) { setRecovering(false); setLinkError(t('This password reset link has expired. Request a new one.')) }
        return data.session
      })
      : supabase.auth.getSession().then(({ data }) => data.session)
    init.then(setSession)
    const { data } = supabase.auth.onAuthStateChange((e, s) => {
      setSession(s)
      if (e === 'PASSWORD_RECOVERY') setRecovering(true)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const userId = session?.user.id
  useEffect(() => {
    if (!userId) { setHousehold(undefined); return }
    setError(null)
    loadHousehold(userId).then(setHousehold, (err) => setError((err as Error).message))
  }, [userId, reload])

  if (!configured) {
    return <div className="center"><h1>Lausemaus</h1><p className="muted">{t('Missing Supabase settings. Copy web/.env.example to web/.env, fill in your project URL and anon key, and rebuild.')}</p></div>
  }
  if (session === undefined) return <Loading />
  if (!session) return <Auth notice={linkError} />
  if (recovering) return <NewPassword onDone={() => setRecovering(false)} />
  if (error) {
    return (
      <div className="center">
        <p className="error-box">{error}</p>
        <button className="btn primary" onClick={() => setReload(reload + 1)}>{t('Try again')}</button>
      </div>
    )
  }
  if (household === undefined) return <Loading />
  if (household === null) return <Onboarding onDone={() => setReload(reload + 1)} />
  return <Main key={household.baby.id} household={household} onLeft={reloadHousehold} />
}

type Open = { kind: 'form'; type: EventType; eventId?: string; prefill?: LogInput } | { kind: 'detail'; eventId: string } | null
interface Toast { id: number; message: string; undo?: () => void }
interface Confirming extends ConfirmOptions { resolve: (ok: boolean) => void }

const PROBLEMS_SEEN = 'babylog:problemsSeen'

/** `onLeft` reloads the household after leaving the baby or being removed by the owner. */
function Main({ household, onLeft }: { household: Household; onLeft: () => void }) {
  const store = useMemo(() => new Store(household.baby, household.me, household.members, onLeft), [household, onLeft])
  const [problems, setProblems] = useState(0)
  const [tab, setTab] = useState<Tab>('today')
  const [open, setOpen] = useState<Open>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const [confirming, setConfirming] = useState<Confirming | null>(null)
  const toastTimer = useRef(0)

  useEffect(() => {
    setErrorContext(household.baby.id)
    void flushErrors()
    store.start()
    return () => store.stop()
  }, [store, household.baby.id])

  // New problems from either phone or the server since Settings > Problems was last opened.
  useEffect(() => {
    const check = () => {
      let seen: string
      try { seen = localStorage.getItem(PROBLEMS_SEEN) ?? new Date(0).toISOString() } catch { seen = new Date(0).toISOString() }
      errorCountSince(household.baby.id, seen).then(setProblems, () => {})
    }
    check()
    const id = setInterval(check, 5 * 60_000)
    return () => clearInterval(id)
  }, [household.baby.id])

  const ui: Ui = useMemo(() => ({
    toast(message, undo) {
      clearTimeout(toastTimer.current)
      setToast({ id: Date.now(), message, undo })
      toastTimer.current = window.setTimeout(() => setToast(null), undo ? 6000 : 2500)
    },
    confirm(o) {
      return new Promise<boolean>((resolve) => setConfirming({ ...o, resolve }))
    },
    openForm: (type, eventId, prefill) => setOpen({ kind: 'form', type, eventId, prefill }),
    openDetail: (eventId) => setOpen({ kind: 'detail', eventId }),
    goTo: (id) => { setTab(id); window.scrollTo({ top: 0 }) },
    problemsSeen: () => {
      try { localStorage.setItem(PROBLEMS_SEEN, new Date().toISOString()) } catch { /* private mode */ }
      setProblems(0)
    },
    leave: onLeft,
  }), [onLeft])

  const close = useCallback(() => setOpen(null), [])
  const answer = (ok: boolean) => { confirming?.resolve(ok); setConfirming(null) }
  const tabs: { id: Tab; icon: LucideIcon; label: string }[] = [
    { id: 'today', icon: House, label: t('Today') },
    { id: 'timeline', icon: CalendarDays, label: t('Timeline') },
    { id: 'health', icon: HeartPulse, label: t('Health') },
    { id: 'trends', icon: TrendingUp, label: t('Trends') },
    { id: 'settings', icon: SettingsIcon, label: t('Settings') },
  ]

  return (
    <StoreContext.Provider value={store}>
      <UiContext.Provider value={ui}>
        <header className="app-header">
          <div className="app-header-inner">
            <div className="titles">
              {tab === 'today' && <BabyLine />}
              <h1>{tabs.find((x) => x.id === tab)!.label}</h1>
            </div>
            <SyncBadge />
          </div>
        </header>
        <main>
          {tab === 'today' && <Today />}
          {tab === 'timeline' && <Timeline />}
          {tab === 'health' && <Checkups />}
          {tab === 'trends' && <Trends />}
          {tab === 'settings' && <Settings />}
        </main>
        <nav className="tabbar">
          <div className="tabbar-inner">
            {tabs.map(({ id, icon: Icon, label }) => (
              <button key={id} className={id === tab ? 'on' : ''} aria-current={id === tab ? 'page' : undefined} onClick={() => ui.goTo(id)}>
                <span className="tab-icon">
                  <Icon size={24} strokeWidth={id === tab ? 2.3 : 1.9} />
                  {id === 'settings' && problems > 0 && <span className="tab-dot" aria-label={t('{n} new problems', { n: problems })} />}
                </span>
                <span>{label}</span>
              </button>
            ))}
          </div>
        </nav>

        <Background />

        {open?.kind === 'form' && <EventForm key={`${open.type}${open.eventId}`} type={open.type} eventId={open.eventId} prefill={open.prefill} onClose={close} />}
        {open?.kind === 'detail' && <EventDetail eventId={open.eventId} onClose={close} />}

        {confirming && (
          <Sheet title={confirming.title} onClose={() => answer(false)}>
            {confirming.message && <p className="muted">{confirming.message}</p>}
            <div className="btn-row">
              <button className="btn" onClick={() => answer(false)}>{t('Cancel')}</button>
              <button className={`btn ${confirming.danger ? 'danger' : 'primary'}`} onClick={() => answer(true)}>{confirming.ok}</button>
            </div>
          </Sheet>
        )}

        {toast && (
          <div className="toast" key={toast.id} role="status">
            <CheckCircle2 size={20} />
            <span>{toast.message}</span>
            {toast.undo && <button className="link" onClick={() => { toast.undo!(); setToast(null) }}>{t('Undo')}</button>}
          </div>
        )}
      </UiContext.Provider>
    </StoreContext.Provider>
  )
}

function Loading() {
  return <div className="center"><div className="spinner" role="status" aria-label={t('Loading…')} /></div>
}

function BabyLine() {
  const { baby } = useSnapshot()
  const age = fmtAge(baby.birthDate)
  return <div className="subtitle">{baby.name}{age ? ` · ${age}` : ''}</div>
}

/** Small status icon in the header; tapping it shows the full status as a toast. */
function SyncBadge() {
  const { status } = useSnapshot()
  const ui = useUi()
  const bad = !!status.error || !status.online
  const busy = !bad && (status.syncing || status.pending > 0)
  const text = !status.online
    ? (status.pending ? t('Offline · {n} waiting', { n: status.pending }) : t('Offline'))
    : status.error ? t('Sync problem')
    : busy ? t('Syncing…')
    : status.lastSync ? t('Synced {ago}', { ago: fmtAgo(status.lastSync) }) : ''
  if (!text) return null
  const Icon = !status.online ? CloudOff : status.error ? CloudAlert : busy ? RefreshCw : Cloud
  const label = status.error ? `${text}: ${status.error}` : text
  return (
    <button type="button" className={`sync ${bad ? 'bad' : busy ? 'busy' : ''}`} aria-label={label} title={label} onClick={() => ui.toast(label)}>
      <Icon size={17} strokeWidth={2.2} />
      {!status.online && status.pending > 0 && <span className="count">{status.pending}</span>}
    </button>
  )
}

/** Keeps the server's reminders in line with the data, after each sync and every 15 minutes. */
function Background() {
  const snap = useSnapshot()
  const now = useNow(15 * 60_000)
  const { lastSync, pending, error } = snap.status
  useEffect(() => {
    if (!lastSync || pending || error) return
    const id = setTimeout(() => void syncReminders(snap.baby, snap.events), 3000)
    return () => clearTimeout(id)
  }, [snap.baby, snap.events, lastSync, pending, error, now])
  return null
}
