import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react'
import type { Store } from '../data/store'
import type { LogInput } from '../domain/mutations'
import type { EventType } from '../domain/types'

export const StoreContext = createContext<Store>(null as unknown as Store)
export const useStore = () => useContext(StoreContext)
export function useSnapshot() {
  const store = useStore()
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}

export type Tab = 'today' | 'timeline' | 'health' | 'trends' | 'settings'

export interface ConfirmOptions { title: string; message?: string; ok: string; danger?: boolean }

export interface Ui {
  toast(message: string, undo?: () => void): void
  confirm(o: ConfirmOptions): Promise<boolean>
  openForm(type: EventType, eventId?: string, prefill?: LogInput): void
  openDetail(eventId: string): void
  goTo(tab: Tab): void
  /** Settings > Problems was opened: clears the dot on the Settings tab. */
  problemsSeen(): void
  /** Reloads after leaving the baby. */
  leave(): void
}
export const UiContext = createContext<Ui>(null as unknown as Ui)
export const useUi = () => useContext(UiContext)

/** Re-renders every `every` ms (running timers, "5 min ago"). */
export function useNow(every = 1000): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(id)
  }, [every])
  return now
}
