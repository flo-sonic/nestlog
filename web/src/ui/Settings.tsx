import { useState } from 'react'
import { t } from '../i18n'
import { createInvite, updateBaby, updateProfile } from '../data/account'
import { supabase } from '../data/supabase'
import { backupFileName, makeBackup, parseBackup, planImport, toCsv, type ImportPlan } from '../domain/backup'
import { restore } from '../domain/mutations'
import { ms, type Baby, type BabySex, type Revision } from '../domain/types'
import { Avatar, Segmented } from './common'
import { useSnapshot, useStore, useUi } from './context'
import { fmtDateTime, ICONS, MEMBER_COLORS, summary, typeName } from './format'

function download(name: string, text: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function Settings() {
  const snap = useSnapshot()
  const store = useStore()
  const ui = useUi()
  const me = snap.members.find((m) => m.userId === store.me.userId) ?? store.me
  const [profile, setProfile] = useState({ displayName: me.displayName, initials: me.initials, colorIndex: me.colorIndex })
  const [baby, setBaby] = useState<Baby>(snap.baby)
  const [invite, setInvite] = useState<string | null>(null)
  const [plan, setPlan] = useState<ImportPlan | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null)
    try { await fn() } catch (err) { setError((err as Error).message ?? String(err)) }
    setBusy(false)
  }

  const allRevisions = (): Revision[] => [...snap.revisionsByEvent.values()].flat()
  const backup = () => makeBackup(snap.baby, snap.members, snap.events, allRevisions(), me.displayName)
  const deleted = snap.events.filter((e) => e.deletedAt).sort((a, b) => b.deletedAt!.localeCompare(a.deletedAt!)).slice(0, 50)

  const onImportFile = async (file: File | undefined) => {
    if (!file) return
    setError(null)
    try {
      const parsed = parseBackup(await file.text())
      setPlan(planImport(parsed, snap.baby.id, new Set(snap.events.map((e) => e.id)), new Set(allRevisions().map((r) => r.id))))
    } catch (err) {
      setError(t('This file is not a Baby Log backup.') + ` (${(err as Error).message})`)
    }
  }

  return (
    <div className="screen">
      {error && <p className="error">{error}</p>}

      <section className="group">
        <h3>{t('You')}</h3>
        <label className="field"><span>{t('Name')}</span>
          <input value={profile.displayName} onChange={(e) => setProfile({ ...profile, displayName: e.target.value })} />
        </label>
        <label className="field"><span>{t('Initials')}</span>
          <input value={profile.initials} maxLength={2} onChange={(e) => setProfile({ ...profile, initials: e.target.value.toUpperCase() })} />
        </label>
        <ColorPicker value={profile.colorIndex} onChange={(colorIndex) => setProfile({ ...profile, colorIndex })} />
        <button className="btn" disabled={busy || !profile.displayName.trim() || !profile.initials.trim()} onClick={() => run(async () => {
          await updateProfile(snap.baby.id, me.userId, profile)
          await store.sync()
          ui.toast(t('Saved'))
        })}>{t('Save')}</button>
      </section>

      <section className="group">
        <h3>{t('Baby')}</h3>
        <label className="field"><span>{t('Name')}</span><input value={baby.name} onChange={(e) => setBaby({ ...baby, name: e.target.value })} /></label>
        <label className="field"><span>{t('Date of birth')}</span><input type="date" value={baby.birthDate} onChange={(e) => setBaby({ ...baby, birthDate: e.target.value })} /></label>
        <div className="field"><span>{t('Sex (for growth charts)')}</span>
          <Segmented<BabySex> options={['female', 'male']} value={baby.sex} onChange={(sex) => setBaby({ ...baby, sex })} label={(s) => t(s === 'female' ? 'Girl' : 'Boy')} />
        </div>
        <button className="btn" disabled={busy || !baby.name.trim() || !baby.birthDate} onClick={() => run(async () => {
          await updateBaby(baby)
          store.setBaby(baby)
          ui.toast(t('Saved'))
        })}>{t('Save')}</button>
      </section>

      <section className="group">
        <h3>{t('Caregivers')}</h3>
        <ul className="list">
          {snap.members.map((m) => (
            <li key={m.userId} className="event-row">
              <Avatar member={m} />
              <div className="grow">{m.displayName}{m.userId === me.userId ? ` (${t('you')})` : ''}</div>
              <span className="muted small">{m.role === 'owner' ? t('Owner') : t('Parent')}</span>
            </li>
          ))}
        </ul>
        {invite ? (
          <div className="invite">
            <p>{t('Your partner opens Baby Log, creates an account and enters this code. It is valid for 7 days.')}</p>
            <div className="code">{invite}</div>
            {'share' in navigator && (
              <button className="btn" onClick={() => navigator.share({ text: t('Join me in Baby Log with code {code}: {url}', { code: invite, url: location.origin }) }).catch(() => {})}>
                {t('Share')}
              </button>
            )}
          </div>
        ) : (
          <button className="btn" disabled={busy} onClick={() => run(async () => setInvite(await createInvite(snap.baby.id)))}>{t('Invite partner')}</button>
        )}
      </section>

      <section className="group">
        <h3>{t('Backup')}</h3>
        <p className="muted small">{t('Your data is stored in your Supabase project. Export a backup now and then and keep it somewhere safe.')}</p>
        <div className="row">
          <button className="btn" onClick={() => download(backupFileName(Date.now(), me.initials), JSON.stringify(backup(), null, 2), 'application/json')}>{t('Export JSON')}</button>
          <button className="btn" onClick={() => download(backupFileName(Date.now(), me.initials, 'csv'), toCsv(backup()), 'text/csv')}>{t('Export CSV')}</button>
        </div>
        <label className="btn file">
          {t('Import JSON backup…')}
          <input type="file" accept="application/json,.json" onChange={(e) => { onImportFile(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {plan && (
          <div className="banner">
            <p>{t('{n} new entries and {r} history items will be added; {e} entries already exist and stay unchanged.', {
              n: plan.newEvents.length, r: plan.newRevisions.length, e: plan.existingEvents,
            })}</p>
            <div className="row">
              <button className="btn" onClick={() => setPlan(null)}>{t('Cancel')}</button>
              <button className="btn primary" disabled={!plan.newEvents.length && !plan.newRevisions.length} onClick={() => {
                store.apply({ events: plan.newEvents, revisions: plan.newRevisions })
                ui.toast(t('Imported {n} entries', { n: plan.newEvents.length }))
                setPlan(null)
              }}>{t('Import')}</button>
            </div>
          </div>
        )}
      </section>

      <section className="group">
        <h3>{t('Recently deleted')}</h3>
        <ul className="list">
          {deleted.map((e) => (
            <li key={e.id} className="event-row">
              <span className="event-icon">{ICONS[e.type]}</span>
              <div className="grow" onClick={() => ui.openDetail(e.id)}>
                <div className="event-title">{typeName(e.type)} · {fmtDateTime(ms(e.startedAt))}</div>
                <div className="muted small">{summary(e)}</div>
              </div>
              <button className="btn" onClick={() => { store.apply(restore(e, store.ctx())); ui.toast(t('Restored')) }}>{t('Restore')}</button>
            </li>
          ))}
          {!deleted.length && <li className="empty">{t('Nothing deleted.')}</li>}
        </ul>
      </section>

      <section className="group">
        <SyncInfo />
        <button className="btn danger wide" onClick={async () => {
          if (snap.status.pending && !(await ui.confirm({ title: t('Sign out?'), message: t('{n} changes have not been uploaded yet and will be lost.', { n: snap.status.pending }), ok: t('Sign out'), danger: true }))) return
          await store.forget()
          await supabase.auth.signOut()
        }}>{t('Sign out')}</button>
      </section>
    </div>
  )
}

export function ColorPicker({ value, onChange }: { value: number; onChange: (i: number) => void }) {
  return (
    <div className="colors" role="radiogroup" aria-label={t('Colour')}>
      {MEMBER_COLORS.map((c, i) => (
        <button key={c} type="button" role="radio" aria-checked={value === i} className={`swatch ${value === i ? 'on' : ''}`} style={{ background: c }} onClick={() => onChange(i)} />
      ))}
    </div>
  )
}

function SyncInfo() {
  const { status } = useSnapshot()
  return (
    <p className="muted small">
      {status.lastSync ? t('Last synced {time}', { time: fmtDateTime(status.lastSync) }) : t('Not synced yet')}
      {status.pending ? ` · ${t('{n} changes waiting', { n: status.pending })}` : ''}
      {status.error ? ` · ${status.error}` : ''}
    </p>
  )
}
