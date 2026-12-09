import { useState } from 'react'
import { t } from '../i18n'
import { createBaby, initialsOf, joinBaby } from '../data/account'
import { supabase } from '../data/supabase'
import type { BabySex } from '../domain/types'
import { Segmented } from './common'
import { ColorPicker } from './Settings'

export function Onboarding({ onDone }: { onDone: () => void }) {
  const [displayName, setDisplayName] = useState('')
  const [initials, setInitials] = useState('')
  const [colorIndex, setColorIndex] = useState(0)
  const [mode, setMode] = useState<'create' | 'join'>('create')
  const [name, setName] = useState('')
  const [birthDate, setBirthDate] = useState('')
  const [sex, setSex] = useState<BabySex>('female')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const profile = { displayName: displayName.trim(), initials: (initials || initialsOf(displayName)).toUpperCase(), colorIndex }
  const ready = profile.displayName && profile.initials && (mode === 'create' ? name.trim() && birthDate : code.trim().length === 6)

  const submit = async () => {
    setBusy(true); setError(null)
    try {
      if (mode === 'create') await createBaby(name.trim(), birthDate, sex, profile)
      else await joinBaby(code, profile)
      onDone()
    } catch (err) {
      setError((err as Error).message)
    }
    setBusy(false)
  }

  return (
    <div className="center">
      <h1>{t('Welcome')}</h1>
      <form className="form" onSubmit={(e) => { e.preventDefault(); if (ready) submit() }}>
        <h3>{t('About you')}</h3>
        <label className="field"><span>{t('Your name')}</span>
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder={t('e.g. Florian')} />
        </label>
        <label className="field"><span>{t('Initials')}</span>
          <input value={initials || initialsOf(displayName)} maxLength={2} onChange={(e) => setInitials(e.target.value.toUpperCase())} />
        </label>
        <ColorPicker value={colorIndex} onChange={setColorIndex} />

        <Segmented options={['create', 'join'] as const} value={mode} onChange={setMode}
          label={(m) => (m === 'create' ? t('Add our baby') : t('Join with a code'))} />

        {mode === 'create' ? (
          <>
            <label className="field"><span>{t("Baby's name")}</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label className="field"><span>{t('Date of birth')}</span><input type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} /></label>
            <div className="field"><span>{t('Sex (for growth charts)')}</span>
              <Segmented<BabySex> options={['female', 'male']} value={sex} onChange={setSex} label={(s) => t(s === 'female' ? 'Girl' : 'Boy')} />
            </div>
          </>
        ) : (
          <label className="field"><span>{t('Invite code from your partner')}</span>
            <input className="code-input" value={code} maxLength={6} autoCapitalize="characters" onChange={(e) => setCode(e.target.value.toUpperCase())} />
          </label>
        )}
        {error && <p className="error">{error}</p>}
        <button className="btn big primary wide" disabled={!ready || busy}>{t('Continue')}</button>
      </form>
      <button className="link" onClick={() => supabase.auth.signOut()}>{t('Sign out')}</button>
    </div>
  )
}
