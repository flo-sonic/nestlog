import { useState } from 'react'
import { t } from '../i18n'
import { supabase } from '../data/supabase'
import { Captcha, captchaConfigured, captchaLoaded } from './Captcha'
import { Field } from './common'

type Mode = 'signIn' | 'signUp' | 'forgot'

/** For new passwords; keep in line with Authentication > Providers > Email > Minimum password length in Supabase. */
export const PASSWORD_MIN = 12

/** Email + password (magic links would open in Safari instead of the installed app). */
export function Auth({ notice }: { notice?: string | null }) {
  const [mode, setMode] = useState<Mode>('signIn')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(notice ? { error: true, text: notice } : null)
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)
  /** Each token works once: increased after every attempt to get a new one. */
  const [captchaRound, setCaptchaRound] = useState(0)

  const submit = async () => {
    setBusy(true); setMessage(null)
    const token = captchaToken ?? undefined
    let signedIn = false
    if (mode === 'signIn') {
      const { error } = await supabase.auth.signInWithPassword({ email, password, options: { captchaToken: token } })
      if (error) setMessage({ error: true, text: error.message })
      else signedIn = true
    } else if (mode === 'signUp') {
      const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: location.origin, captchaToken: token } })
      if (error) setMessage({ error: true, text: error.message })
      else if (!data.session) setMessage({ error: false, text: t('Check your email and tap the confirmation link, then sign in here.') })
      else signedIn = true
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin, captchaToken: token })
      if (error) setMessage({ error: true, text: error.message })
      else setMessage({ error: false, text: t('If there is an account for this address, an email with a link to set a new password is on its way.') })
    }
    // Start the app without Cloudflare's script on the page (see Captcha.tsx); the session is already saved.
    if (signedIn && captchaLoaded()) { location.reload(); return }
    if (captchaConfigured) setCaptchaRound((r) => r + 1)
    setBusy(false)
  }

  const go = (m: Mode) => { setMode(m); setMessage(null) }

  return (
    <div className="center">
      <div className="brand">
        <img src="/icon.svg" alt="" />
        <h1>Lausemaus</h1>
      </div>
      <form className="form card" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <Field label={t('Email')}>
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        {mode !== 'forgot' && (
          <Field label={t('Password')}>
            <input type="password" autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'} minLength={mode === 'signUp' ? PASSWORD_MIN : undefined} required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
        )}
        {captchaConfigured && <Captcha round={captchaRound} onToken={setCaptchaToken} />}
        {message && <p className={message.error ? 'error-box' : 'muted small'}>{message.text}</p>}
        <button className="btn big primary wide" disabled={busy || (captchaConfigured && !captchaToken)}>
          {mode === 'signIn' ? t('Sign in') : mode === 'signUp' ? t('Create account') : t('Send reset link')}
        </button>
      </form>
      {mode === 'signIn' && <button className="link" onClick={() => go('forgot')}>{t('Forgot password?')}</button>}
      <button className="link" onClick={() => go(mode === 'signIn' ? 'signUp' : 'signIn')}>
        {mode === 'signIn' ? t('New here? Create an account') : t('Already have an account? Sign in')}
      </button>
    </div>
  )
}

/** Shown after opening the link from the password-reset email (the link signs in for this one purpose). */
export function NewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const mismatch = repeat !== '' && repeat !== password
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async () => {
    if (password !== repeat) { setError(t("The passwords don't match.")); return }
    setBusy(true); setError(null)
    const { error } = await supabase.auth.updateUser({ password })
    // Whoever made a reset necessary may still be signed in elsewhere.
    if (!error) await supabase.auth.signOut({ scope: 'others' }).catch(() => {})
    setBusy(false)
    if (error) setError(error.message)
    else onDone()
  }
  return (
    <div className="center">
      <div className="brand">
        <img src="/icon.svg" alt="" />
        <h1>{t('New password')}</h1>
      </div>
      <form className="form card" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <Field label={t('New password')}>
          <input type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label={t('Repeat new password')}>
          <input type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        </Field>
        <p className="muted small">{t('At least {n} characters.', { n: PASSWORD_MIN })}</p>
        {mismatch && !error && <p className="error-box">{t("The passwords don't match.")}</p>}
        {error && <p className="error-box">{error}</p>}
        <button className="btn big primary wide" disabled={busy || mismatch}>{t('Save new password')}</button>
      </form>
    </div>
  )
}
