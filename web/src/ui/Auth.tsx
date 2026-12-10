import { useState } from 'react'
import { t } from '../i18n'
import { supabase } from '../data/supabase'
import { Field } from './common'

/** Email + password (magic links would open in Safari instead of the installed app). */
export function Auth() {
  const [mode, setMode] = useState<'signIn' | 'signUp'>('signIn')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null)

  const submit = async () => {
    setBusy(true); setMessage(null)
    if (mode === 'signIn') {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setMessage({ error: true, text: error.message })
    } else {
      const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: location.origin } })
      if (error) setMessage({ error: true, text: error.message })
      else if (!data.session) setMessage({ error: false, text: t('Check your email and tap the confirmation link, then sign in here.') })
    }
    setBusy(false)
  }

  return (
    <div className="center">
      <div className="brand">
        <img src="/icon.svg" alt="" />
        <h1>Baby Log</h1>
      </div>
      <form className="form card" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <Field label={t('Email')}>
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={t('Password')}>
          <input type="password" autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'} minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {message && <p className={message.error ? 'error-box' : 'muted small'}>{message.text}</p>}
        <button className="btn big primary wide" disabled={busy}>{mode === 'signIn' ? t('Sign in') : t('Create account')}</button>
      </form>
      <button className="link" onClick={() => { setMode(mode === 'signIn' ? 'signUp' : 'signIn'); setMessage(null) }}>
        {mode === 'signIn' ? t('New here? Create an account') : t('Already have an account? Sign in')}
      </button>
    </div>
  )
}
