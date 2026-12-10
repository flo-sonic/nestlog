import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { CalendarDays, CheckCircle2, Cloud, CloudAlert, CloudOff, House, RefreshCw, Settings as SettingsIcon, Stethoscope, TrendingUp, type LucideIcon } from 'lucide-react'
import { t } from '../i18n'
import { loadHousehold, type Household } from '../data/account'
import { Store } from '../data/store'
import { configured, supabase } from '../data/supabase'
import type { LogInput } from '../domain/mutations'
import type { EventType } from '../domain/types'
import { Auth } from './Auth'
import { Checkups } from './Checkups'
import { Sheet } from './common'
import { StoreContext, UiContext, useSnapshot, useUi, type ConfirmOptions, type Tab, type Ui } from './context'
import { EventDetail } from './EventDetail'
import { EventForm } from './EventForm'
import { fmtAge, fmtAgo } from './format'
import { Growth } from './Growth'
import { Onboarding } from './Onboarding'
import { Settings } from './Settings'
import { Timeline } from './Timeline'
import { Today } from './Today'

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [household, setHousehold] = useState<Household | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const userId = session?.user.id
  useEffect(() => {
    if (!userId) { setHousehold(undefined); return }
    setError(null)
    loadHousehold(userId).then(setHousehold, (err) => setError((err as Error).message))
  }, [userId, reload])

  if (!configured) {
    return <div className="center"><h1>Baby Log</h1><p className="muted">{t('Missing Supabase settings. Copy web/.env.example to web/.env, fill in your project URL and anon key, and rebuild.')}</p></div>
  }
  if (session === undefined) return <Loading />
  if (!session) return <Auth />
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
  return <Main key={household.baby.id} household={household} />
}

type Open = { kind: 'form'; type: EventType; eventId?: string; prefill?: LogInput } | { kind: 'detail'; eventId: string } | null
interface Toast { id: number; message: string; undo?: () => void }
interface Confirming extends ConfirmOptions { resolve: (ok: boolean) => void }

function Main({ household }: { household: Household }) {
  const store = useMemo(() => new Store(household.baby, household.me, household.members), [household])
  const [tab, setTab] = useState<Tab>('today')
  const [open, setOpen] = useState<Open>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const [confirming, setConfirming] = useState<Confirming | null>(null)
  const toastTimer = useRef(0)

  useEffect(() => {
    store.start()
    return () => store.stop()
  }, [store])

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
  }), [])

  const close = useCallback(() => setOpen(null), [])
  const answer = (ok: boolean) => { confirming?.resolve(ok); setConfirming(null) }
  const tabs: { id: Tab; icon: LucideIcon; label: string }[] = [
    { id: 'today', icon: House, label: t('Today') },
    { id: 'timeline', icon: CalendarDays, label: t('Timeline') },
    { id: 'checkups', icon: Stethoscope, label: t('Check-ups') },
    { id: 'growth', icon: TrendingUp, label: t('Growth') },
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
          {tab === 'checkups' && <Checkups />}
          {tab === 'growth' && <Growth />}
          {tab === 'settings' && <Settings />}
        </main>
        <nav className="tabbar">
          <div className="tabbar-inner">
            {tabs.map(({ id, icon: Icon, label }) => (
              <button key={id} className={id === tab ? 'on' : ''} aria-current={id === tab ? 'page' : undefined} onClick={() => ui.goTo(id)}>
                <Icon size={24} strokeWidth={id === tab ? 2.3 : 1.9} /><span>{label}</span>
              </button>
            ))}
          </div>
        </nav>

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
