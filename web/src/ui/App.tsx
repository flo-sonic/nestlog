import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { t } from '../i18n'
import { loadHousehold, type Household } from '../data/account'
import { Store } from '../data/store'
import { configured, supabase } from '../data/supabase'
import type { EventType } from '../domain/types'
import { Auth } from './Auth'
import { Sheet } from './common'
import { StoreContext, UiContext, useSnapshot, type ConfirmOptions, type Ui } from './context'
import { EventDetail } from './EventDetail'
import { EventForm } from './EventForm'
import { fmtAgo } from './format'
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
    return <div className="center"><h1>Baby Log</h1><p>{t('Missing Supabase settings. Copy web/.env.example to web/.env, fill in your project URL and anon key, and rebuild.')}</p></div>
  }
  if (session === undefined) return <div className="center muted">{t('Loading…')}</div>
  if (!session) return <Auth />
  if (error) {
    return (
      <div className="center">
        <p className="error">{error}</p>
        <button className="btn" onClick={() => setReload(reload + 1)}>{t('Try again')}</button>
      </div>
    )
  }
  if (household === undefined) return <div className="center muted">{t('Loading…')}</div>
  if (household === null) return <Onboarding onDone={() => setReload(reload + 1)} />
  return <Main key={household.baby.id} household={household} />
}

type Tab = 'today' | 'timeline' | 'growth' | 'settings'
type Open = { kind: 'form'; type: EventType; eventId?: string } | { kind: 'detail'; eventId: string } | null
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
    openForm: (type, eventId) => setOpen({ kind: 'form', type, eventId }),
    openDetail: (eventId) => setOpen({ kind: 'detail', eventId }),
  }), [])

  const close = useCallback(() => setOpen(null), [])
  const answer = (ok: boolean) => { confirming?.resolve(ok); setConfirming(null) }
  const tabs: { id: Tab; icon: string; label: string }[] = [
    { id: 'today', icon: '🏠', label: t('Today') },
    { id: 'timeline', icon: '🗓️', label: t('Timeline') },
    { id: 'growth', icon: '📈', label: t('Growth') },
    { id: 'settings', icon: '⚙️', label: t('Settings') },
  ]

  return (
    <StoreContext.Provider value={store}>
      <UiContext.Provider value={ui}>
        <header className="top">
          <h1>{tabs.find((x) => x.id === tab)!.label}</h1>
          <SyncBadge />
        </header>
        <main>
          {tab === 'today' && <Today />}
          {tab === 'timeline' && <Timeline />}
          {tab === 'growth' && <Growth />}
          {tab === 'settings' && <Settings />}
        </main>
        <nav className="tabs">
          {tabs.map((x) => (
            <button key={x.id} className={x.id === tab ? 'on' : ''} onClick={() => setTab(x.id)}>
              <span>{x.icon}</span>{x.label}
            </button>
          ))}
        </nav>

        {open?.kind === 'form' && <EventForm key={`${open.type}${open.eventId}`} type={open.type} eventId={open.eventId} onClose={close} />}
        {open?.kind === 'detail' && <EventDetail eventId={open.eventId} onClose={close} />}

        {confirming && (
          <Sheet title={confirming.title} onClose={() => answer(false)}>
            {confirming.message && <p>{confirming.message}</p>}
            <div className="row">
              <button className="btn" onClick={() => answer(false)}>{t('Cancel')}</button>
              <button className={`btn ${confirming.danger ? 'danger' : 'primary'}`} onClick={() => answer(true)}>{confirming.ok}</button>
            </div>
          </Sheet>
        )}

        {toast && (
          <div className="toast" key={toast.id} role="status">
            <span>{toast.message}</span>
            {toast.undo && <button className="link" onClick={() => { toast.undo!(); setToast(null) }}>{t('Undo')}</button>}
          </div>
        )}
      </UiContext.Provider>
    </StoreContext.Provider>
  )
}

function SyncBadge() {
  const { status } = useSnapshot()
  const text = !status.online
    ? (status.pending ? t('Offline · {n} waiting', { n: status.pending }) : t('Offline'))
    : status.error ? t('Sync problem')
    : status.syncing || status.pending ? t('Syncing…')
    : status.lastSync ? t('Synced {ago}', { ago: fmtAgo(status.lastSync) }) : ''
  return <span className={`sync ${status.error || !status.online ? 'bad' : ''}`} title={status.error ?? ''}>{text}</span>
}
