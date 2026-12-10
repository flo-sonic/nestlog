import { useEffect, useState } from 'react'
import { Bell, Download, FileJson, LogOut, Share, Trash2, Upload, UserPlus } from 'lucide-react'
import { t } from '../i18n'
import { createInvite, updateBaby, updateProfile } from '../data/account'
import { disablePush, enablePush, pushState, type PushState } from '../data/push'
import { supabase } from '../data/supabase'
import { backupFileName, makeBackup, parseBackup, planImport, toCsv, type ImportPlan } from '../domain/backup'
import { restore } from '../domain/mutations'
import { ms, type Baby, type BabySex, type Revision } from '../domain/types'
import { Avatar, Field, Group, SectionHead, Segmented } from './common'
import { useSnapshot, useStore, useUi } from './context'
import { fmtDateTime, MEMBER_COLORS, summary, typeName } from './format'
import { TypeIcon } from './icons'
import { getThemePref, setThemePref, type ThemePref } from './theme'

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
  const [theme, setTheme] = useState<ThemePref>(getThemePref)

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
      {error && <p className="error-box">{error}</p>}

      <section className="group">
        <SectionHead title={t('You')} />
        <div className="card">
        <div className="fields-2">
          <Field label={t('Name')}>
            <input value={profile.displayName} onChange={(e) => setProfile({ ...profile, displayName: e.target.value })} />
          </Field>
          <Field label={t('Initials')}>
            <input value={profile.initials} maxLength={2} onChange={(e) => setProfile({ ...profile, initials: e.target.value.toUpperCase() })} />
          </Field>
        </div>
        <Group label={t('Colour')}><ColorPicker value={profile.colorIndex} onChange={(colorIndex) => setProfile({ ...profile, colorIndex })} /></Group>
        <button className="btn primary" disabled={busy || !profile.displayName.trim() || !profile.initials.trim()} onClick={() => run(async () => {
          await updateProfile(snap.baby.id, me.userId, profile)
          await store.sync()
          ui.toast(t('Saved'))
        })}>{t('Save')}</button>
        </div>
      </section>

      <section className="group">
        <SectionHead title={t('Baby')} />
        <div className="card">
        <Field label={t('Name')}><input value={baby.name} onChange={(e) => setBaby({ ...baby, name: e.target.value })} /></Field>
        <Field label={t('Date of birth')}><input type="date" value={baby.birthDate} onChange={(e) => setBaby({ ...baby, birthDate: e.target.value })} /></Field>
        <Group label={t('Sex (for growth charts)')}>
          <Segmented<BabySex> options={['female', 'male']} value={baby.sex} onChange={(sex) => setBaby({ ...baby, sex })} label={(s) => t(s === 'female' ? 'Girl' : 'Boy')} />
        </Group>
        <button className="btn primary" disabled={busy || !baby.name.trim() || !baby.birthDate} onClick={() => run(async () => {
          await updateBaby(baby)
          store.setBaby(baby)
          ui.toast(t('Saved'))
        })}>{t('Save')}</button>
        </div>
      </section>

      <section className="group">
        <SectionHead title={t('Caregivers')} />
        <div className="stack">
        <ul className="list plain">
          {snap.members.map((m) => (
            <li key={m.userId} className="event-row">
              <Avatar member={m} />
              <div className="grow">{m.displayName}{m.userId === me.userId ? <span className="muted"> ({t('you')})</span> : ''}</div>
              <span className="tag">{m.role === 'owner' ? t('Owner') : t('Parent')}</span>
            </li>
          ))}
        </ul>
        {invite ? (
          <div className="card invite">
            <p className="muted small">{t('Your partner opens Baby Log, creates an account and enters this code. It is valid for 7 days.')}</p>
            <div className="code">{invite}</div>
            {'share' in navigator && (
              <button className="btn surface" onClick={() => navigator.share({ text: t('Join me in Baby Log with code {code}: {url}', { code: invite, url: location.origin }) }).catch(() => {})}>
                <Share size={18} />{t('Share')}
              </button>
            )}
          </div>
        ) : (
          <button className="btn surface wide" disabled={busy} onClick={() => run(async () => setInvite(await createInvite(snap.baby.id)))}><UserPlus size={18} />{t('Invite partner')}</button>
        )}
        </div>
      </section>

      <section className="group">
        <SectionHead title={t('Appearance')} />
        <Segmented<ThemePref> options={['system', 'light', 'dark']} value={theme} onChange={(v) => { setTheme(v); setThemePref(v) }}
          label={(v) => t(v === 'system' ? 'Automatic' : v === 'light' ? 'Light' : 'Dark')} />
      </section>

      <Notifications />

      <section className="group">
        <SectionHead title={t('Backup')} />
        <div className="stack">
        <p className="hint">{t('Your data is stored in your Supabase project. Export a backup now and then and keep it somewhere safe.')}</p>
        <div className="stack">
          <button className="btn surface" onClick={() => download(backupFileName(Date.now(), me.initials), JSON.stringify(backup(), null, 2), 'application/json')}><FileJson size={18} />{t('Export JSON')}</button>
          <button className="btn surface" onClick={() => download(backupFileName(Date.now(), me.initials, 'csv'), toCsv(backup()), 'text/csv')}><Download size={18} />{t('Export CSV')}</button>
        </div>
        <label className="btn surface file">
          <Upload size={18} />{t('Import JSON backup…')}
          <input type="file" accept="application/json,.json" onChange={(e) => { onImportFile(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {plan && (
          <div className="banner">
            <p className="banner-msg">{t('{n} new entries and {r} history items will be added; {e} entries already exist and stay unchanged.', {
              n: plan.newEvents.length, r: plan.newRevisions.length, e: plan.existingEvents,
            })}</p>
            <div className="btn-row">
              <button className="btn surface" onClick={() => setPlan(null)}>{t('Cancel')}</button>
              <button className="btn primary" disabled={!plan.newEvents.length && !plan.newRevisions.length} onClick={() => {
                store.apply({ events: plan.newEvents, revisions: plan.newRevisions })
                ui.toast(t('Imported {n} entries', { n: plan.newEvents.length }))
                setPlan(null)
              }}>{t('Import')}</button>
            </div>
          </div>
        )}
        </div>
      </section>

      <section className="group">
        <SectionHead title={t('Recently deleted')} />
        {deleted.length > 0 ? (
          <ul className="list">
            {deleted.map((e) => (
              <li key={e.id} className="event-row">
                <TypeIcon type={e.type} />
                <div className="grow" style={{ cursor: 'pointer' }} onClick={() => ui.openDetail(e.id)}>
                  <div className="event-title">{typeName(e.type)}</div>
                  <div className="event-sub small">{fmtDateTime(ms(e.startedAt))} · {summary(e)}</div>
                </div>
                <button className="btn sm" onClick={() => { store.apply(restore(e, store.ctx())); ui.toast(t('Restored')) }}>{t('Restore')}</button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="card empty"><Trash2 size={26} />{t('Nothing deleted.')}</div>
        )}
      </section>

      <section className="group stack">
        <SyncInfo />
        <button className="btn danger wide" onClick={async () => {
          if (snap.status.pending && !(await ui.confirm({ title: t('Sign out?'), message: t('{n} changes have not been uploaded yet and will be lost.', { n: snap.status.pending }), ok: t('Sign out'), danger: true }))) return
          await disablePush().catch(() => {})
          await store.forget()
          await supabase.auth.signOut()
        }}><LogOut size={18} />{t('Sign out')}</button>
      </section>
    </div>
  )
}

export function ColorPicker({ value, onChange }: { value: number; onChange: (i: number) => void }) {
  return (
    <div className="colors" role="radiogroup" aria-label={t('Colour')}>
      {MEMBER_COLORS.map((c, i) => (
        <button key={c} type="button" role="radio" aria-checked={value === i} aria-label={c} className={`swatch ${value === i ? 'on' : ''}`} style={{ background: c, color: c }} onClick={() => onChange(i)} />
      ))}
    </div>
  )
}

function SyncInfo() {
  const { status } = useSnapshot()
  return (
    <p className="hint">
      {status.lastSync ? t('Last synced {time}', { time: fmtDateTime(status.lastSync) }) : t('Not synced yet')}
      {status.pending ? ` · ${t('{n} changes waiting', { n: status.pending })}` : ''}
      {status.error ? ` · ${status.error}` : ''}
    </p>
  )
}

function Notifications() {
  const snap = useSnapshot()
  const [state, setState] = useState<PushState | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { pushState().then(setState, () => setState('unsupported')) }, [])
  if (!state) return null
  const toggle = async (on: boolean) => {
    setError(null)
    try {
      if (on) setState(await enablePush(snap.baby.id))
      else { await disablePush(); setState('off') }
    } catch (err) {
      setError((err as Error).message)
    }
  }
  const hint = {
    unconfigured: t('Notifications are not set up for this installation yet (see the README).'),
    unsupported: t('On iPhone, notifications need iOS 16.4 or later and Baby Log added to the Home Screen.'),
    denied: t('Notifications are turned off for Baby Log in the iPhone settings.'),
    off: t('Get a notification when your partner logs something or starts a timer.'),
    on: t('Get a notification when your partner logs something or starts a timer.'),
  }[state]
  return (
    <section className="group">
      <SectionHead title={t('Notifications')} />
      <div className="stack">
        {(state === 'on' || state === 'off') && (
          <label className="toggle">
            <span className="row"><Bell size={18} />{t('Partner activity')}</span>
            <input type="checkbox" checked={state === 'on'} onChange={(e) => toggle(e.target.checked)} />
          </label>
        )}
        <p className="hint">{hint}</p>
        {error && <p className="error-box">{error}</p>}
      </div>
    </section>
  )
}
