// Cloudflare Turnstile in front of sign-in, sign-up and the password-reset email, so bots can't mass-create
// accounts or try passwords. Supabase checks the token (Authentication > Attack Protection).
//
// The script comes from Cloudflare and runs in this page, so it is only loaded on the sign-in screen, and the
// app reloads after signing in (see Auth.tsx): it is never on the page while baby data is shown.

import { useEffect, useRef, useState } from 'react'
import { lang, t } from '../i18n'

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined
const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

/** False when this deployment has no site key: then no check is shown and no token is sent. */
export const captchaConfigured = Boolean(SITE_KEY)

interface Turnstile {
  render(el: HTMLElement, options: Record<string, unknown>): string
  reset(id: string): void
  remove(id: string): void
}

let loading: Promise<Turnstile> | null = null

function load(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const s = Object.assign(document.createElement('script'), { src: SRC, async: true })
    s.onload = () => {
      const ts = (window as { turnstile?: Turnstile }).turnstile
      if (ts) resolve(ts)
      else reject(new Error('Turnstile missing'))
    }
    s.onerror = () => { loading = null; s.remove(); reject(new Error('Turnstile failed to load')) }
    document.head.appendChild(s)
  })
  return loading
}

/** Whether the Turnstile script was put on this page. */
export const captchaLoaded = () => loading !== null

/**
 * The check. `onToken` gets a token once it passes, and null when it expires or fails. A token works once:
 * increase `round` after each attempt to get a fresh one.
 */
export function Captcha({ round, onToken }: { round: number; onToken: (token: string | null) => void }) {
  const el = useRef<HTMLDivElement>(null)
  const widget = useRef<{ ts: Turnstile; id: string } | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let gone = false
    load().then((ts) => {
      if (gone || !el.current) return
      const id = ts.render(el.current, {
        sitekey: SITE_KEY,
        language: lang,
        theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
        appearance: 'interaction-only',
        size: 'flexible',
        callback: (token: string) => onToken(token),
        'expired-callback': () => onToken(null),
        'error-callback': () => onToken(null),
      })
      widget.current = { ts, id }
    }, () => { if (!gone) setFailed(true) })
    return () => {
      gone = true
      widget.current?.ts.remove(widget.current.id)
      widget.current = null
    }
  }, [attempt, onToken])

  useEffect(() => {
    if (!round || !widget.current) return
    onToken(null)
    widget.current.ts.reset(widget.current.id)
  }, [round, onToken])

  if (failed) {
    return (
      <div className="error-box">
        <p>{t("The security check couldn't load. Check your connection and try again.")}</p>
        <button type="button" className="link" onClick={() => { setFailed(false); setAttempt((a) => a + 1) }}>{t('Try again')}</button>
      </div>
    )
  }
  return <div ref={el} />
}
