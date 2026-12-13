import { useRef, useState } from 'react'
import { t } from '../i18n'
import { createBaby, initialsOf, joinBaby } from '../data/account'
import { supabase } from '../data/supabase'
import type { BabySex } from '../domain/types'
import { DateInput, Field, Group, SectionHead, Segmented } from './common'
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
  const [nameMissing, setNameMissing] = useState(false)
  const nameInput = useRef<HTMLInputElement>(null)

  const profile = { displayName: displayName.trim(), initials: (initials || initialsOf(displayName)).toUpperCase(), colorIndex }
  // The first thing still missing, said out loud when Continue is pressed (a greyed-out button doesn't say why).
  const missing = !profile.displayName ? t('Enter your name to continue.')
    : mode === 'create' ? (!name.trim() ? t("Enter your baby's name to continue.") : !birthDate ? t('Enter the date of birth to continue.') : null)
    : code.replace(/[^A-Za-z0-9]/g, '').length !== 10 ? t('Enter the 10-character invite code to continue.') : null

  const submit = async () => {
    if (missing) {
      setError(missing)
      setNameMissing(!profile.displayName)
      if (!profile.displayName) nameInput.current?.focus()
      return
    }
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
      <div className="brand">
        <img src="/icon.svg" alt="" />
        <h1>{t('Welcome')}</h1>
      </div>
      <form className="form" style={{ textAlign: 'left' }} onSubmit={(e) => { e.preventDefault(); submit() }}>
        <section>
          <SectionHead title={t('About you')} />
          <div className="card form">
            <div className="fields-2">
              <Field label={t('Your name')}>
                <input ref={nameInput} value={displayName} aria-invalid={nameMissing}
                  onChange={(e) => { setDisplayName(e.target.value); setNameMissing(false); if (error === missing) setError(null) }} placeholder={t('e.g. Florian')} />
              </Field>
              <Field label={t('Initials')}>
                <input value={initials || initialsOf(displayName)} maxLength={2} onChange={(e) => setInitials(e.target.value.toUpperCase())} />
              </Field>
            </div>
            <ColorPicker value={colorIndex} onChange={setColorIndex} />
          </div>
        </section>

        <Segmented options={['create', 'join'] as const} value={mode} onChange={setMode}
          label={(m) => (m === 'create' ? t('Add our baby') : t('Join with a code'))} />

        <div className="card form">
          {mode === 'create' ? (
            <>
              <Field label={t("Baby's name")}><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Field label={t('Date of birth')}><DateInput type="date" value={birthDate} onChange={setBirthDate} /></Field>
              <Group label={t('Sex (for growth charts)')}>
                <Segmented<BabySex> options={['female', 'male']} value={sex} onChange={setSex} label={(s) => t(s === 'female' ? 'Girl' : 'Boy')} />
              </Group>
            </>
          ) : (
            <Field label={t('Invite code from your partner')}>
              <input className="code-input" value={code} maxLength={12} autoCapitalize="characters" onChange={(e) => setCode(e.target.value.toUpperCase())} />
            </Field>
          )}
        </div>
        {error && <p className="error-box">{error}</p>}
        <button className="btn big primary wide" disabled={busy}>{t('Continue')}</button>
      </form>
      <button className="link" onClick={() => supabase.auth.signOut()}>{t('Sign out')}</button>
    </div>
  )
}
