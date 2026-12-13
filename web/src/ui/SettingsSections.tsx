// Settings sections: caregivers and invites, quick buttons and usual amounts, notification preferences,
// server backups, problems, and the account (password, deletion).

import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowDown, ArrowUp, Bell, CloudDownload, KeyRound, LogOut, Trash2, UserMinus, X } from 'lucide-react'
import { t } from '../i18n'
import { deleteAccount, leaveBaby, openInvites, removeMember, revokeInvite, type Invite } from '../data/account'
import { downloadServerBackup, listServerBackups, type ServerBackup } from '../data/backups'
import { recentErrors, type ErrorReport } from '../data/errors'
import { disablePush, enablePush, pushState, type PushState } from '../data/push'
import { supabase } from '../data/supabase'
import { QUICK_MAX, type NotifyKind } from '../domain/settings'
import { EVENT_TYPES, type EventType } from '../domain/types'
import { useSettings } from './actions'
import { PASSWORD_MIN } from './Auth'
import { DateInput, Field, SectionHead } from './common'
import { useSnapshot, useStore, useUi } from './context'
import { fmtDate, fmtDateTime, parseNum, typeName } from './format'
import { TypeIcon } from './icons'

/** Runs an async action with a busy flag and an inline error. */
function useRun() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null)
    try { await fn() } catch (err) { setError((err as Error).message ?? String(err)) }
    setBusy(false)
  }
  return { busy, error, run }
}

// Caregivers ------------------------------------------------------------------------------------

/** Remove buttons (owner only), open invite codes with "withdraw", and leaving. */
export function CaregiverControls({ invite }: { invite: string | null }) {
  const snap = useSnapshot()
  const store = useStore()
  const ui = useUi()
  const { busy, error, run } = useRun()
  const [invites, setInvites] = useState<Invite[]>([])
  const owner = snap.members.find((m) => m.userId === store.me.userId)?.role === 'owner'
  const alone = snap.members.length === 1

  useEffect(() => { openInvites(snap.baby.id).then(setInvites, () => {}) }, [snap.baby.id, invite])

  return (
    <div className="stack">
      {owner && snap.members.filter((m) => m.userId !== store.me.userId).map((m) => (
        <button key={m.userId} className="btn surface wide" disabled={busy} onClick={async () => {
          if (!(await ui.confirm({
            title: t('Remove {name}?', { name: m.displayName }),
            message: t('{name} will no longer see or log anything for {baby}. Their entries stay.', { name: m.displayName, baby: snap.baby.name }),
            ok: t('Remove'), danger: true,
          }))) return
          run(async () => { await removeMember(snap.baby.id, m.userId); await store.sync(); ui.toast(t('Removed')) })
        }}><UserMinus size={18} />{t('Remove {name}', { name: m.displayName })}</button>
      ))}
      {invites.length > 0 && (
        <ul className="list plain">
          {invites.map((i) => (
            <li key={i.code} className="event-row">
              <div className="grow">
                <div className="event-title mono">{i.code}</div>
                <div className="event-sub small">{t('Unused invite code, valid until {date}', { date: fmtDateTime(Date.parse(i.expiresAt)) })}</div>
              </div>
              <button className="btn sm" disabled={busy} onClick={() => run(async () => {
                await revokeInvite(i.code)
                setInvites(await openInvites(snap.baby.id))
                ui.toast(t('Invite withdrawn'))
              })}><X size={15} />{t('Withdraw')}</button>
            </li>
          ))}
        </ul>
      )}
      <button className="btn ghost danger-text wide" disabled={busy} onClick={async () => {
        if (!(await ui.confirm(alone ? {
          title: t('Delete {baby} and all entries?', { baby: snap.baby.name }),
          message: t('You are the only caregiver, so leaving deletes everything logged for {baby}. Export a backup first if you want to keep it.', { baby: snap.baby.name }),
          ok: t('Delete everything'), danger: true,
        } : {
          title: t('Leave {baby}?', { baby: snap.baby.name }),
          message: t('You will no longer see {baby}’s entries. Your entries stay for the others. You can be invited again.', { baby: snap.baby.name }),
          ok: t('Leave'), danger: true,
        }))) return
        run(async () => {
          await disablePush().catch(() => {})
          await leaveBaby(snap.baby.id)
          await store.forget()
          ui.leave()
        })
      }}><LogOut size={18} />{alone ? t('Delete {baby}', { baby: snap.baby.name }) : t('Leave {baby}', { baby: snap.baby.name })}</button>
      {error && <p className="error-box">{error}</p>}
    </div>
  )
}

// Quick buttons and usual amounts ---------------------------------------------------------------

const QUICK_CHOICES = EVENT_TYPES.filter((x) => x !== 'note' && x !== 'checkup' && x !== 'vaccination' && x !== 'milestone' && x !== 'tooth')

export function QuickButtons() {
  const ui = useUi()
  const { settings, prefs, saveSettings, savePrefs } = useSettings()
  const { busy, error, run } = useRun()
  const [list, setList] = useState<EventType[]>(prefs.quickButtons)
  const [amounts, setAmounts] = useState(settings.bottlePresets.join(', '))
  const move = (i: number, d: -1 | 1) => {
    const next = [...list]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    setList(next)
  }
  const toggle = (type: EventType) => setList(list.includes(type) ? list.filter((x) => x !== type) : [...list, type].slice(0, QUICK_MAX))
  const parsed = amounts.split(/[,;\s]+/).filter(Boolean).map(parseNum)
  const amountsOk = parsed.every((n) => n > 0 && n < 1000) && parsed.length <= 8

  return (
    <section className="group">
      <SectionHead title={t('Quick buttons')} />
      <div className="card stack">
        <p className="hint flush">{t('Choose up to {n} buttons for the Today screen, in your order. Everything else is under "More". Only for you.', { n: QUICK_MAX })}</p>
        <ul className="list plain">
          {list.map((type, i) => (
            <li key={type} className="event-row">
              <TypeIcon type={type} size="sm" />
              <div className="grow">{typeName(type)}</div>
              <div className="reorder">
                <button className="icon-btn" disabled={i === 0} aria-label={t('Move up')} onClick={() => move(i, -1)}><ArrowUp size={16} /></button>
                <button className="icon-btn" disabled={i === list.length - 1} aria-label={t('Move down')} onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
                <button className="icon-btn" aria-label={t('Remove')} onClick={() => toggle(type)}><X size={16} /></button>
              </div>
            </li>
          ))}
        </ul>
        {QUICK_CHOICES.some((x) => !list.includes(x)) && (
          <div className="chips">
            {QUICK_CHOICES.filter((x) => !list.includes(x)).map((type) => (
              <button key={type} className="chip" disabled={list.length >= QUICK_MAX} onClick={() => toggle(type)}>+ {typeName(type)}</button>
            ))}
          </div>
        )}
        <Field label={t('Usual bottle amounts (ml, shared)')}>
          <input inputMode="numeric" value={amounts} onChange={(e) => setAmounts(e.target.value)} placeholder="90, 120, 150" />
        </Field>
        {!amountsOk && <p className="error-box">{t('Enter up to 8 amounts between 1 and 999 ml, separated by commas.')}</p>}
        {error && <p className="error-box">{error}</p>}
        <button className="btn primary" disabled={busy || !amountsOk || !list.length} onClick={() => run(async () => {
          await savePrefs({ ...prefs, quickButtons: list })
          await saveSettings({ ...settings, bottlePresets: [...new Set(parsed)].sort((a, b) => a - b) })
          ui.toast(t('Saved'))
        })}>{t('Save')}</button>
      </div>
    </section>
  )
}

// Notifications ---------------------------------------------------------------------------------

const KIND_LABELS: Record<NotifyKind, string> = {
  partner: 'Partner activity',
  timer: 'Timer still running',
  feed: 'Feed due',
  medication: 'Next medication dose possible',
  checkup: 'Check-ups and vaccinations',
}

export function Notifications() {
  const snap = useSnapshot()
  const ui = useUi()
  const { settings, prefs, saveSettings, savePrefs } = useSettings()
  const [state, setState] = useState<PushState | null>(null)
  const { busy, error, run } = useRun()
  const [draft, setDraft] = useState({
    notify: prefs.notify, quiet: !!(prefs.quietFrom && prefs.quietTo), quietFrom: prefs.quietFrom ?? '22:00', quietTo: prefs.quietTo ?? '07:00',
    feedH: settings.feedReminderH != null ? String(settings.feedReminderH) : '',
  })
  useEffect(() => { pushState().then(setState, () => setState('unsupported')) }, [])
  if (!state) return null

  const toggle = (on: boolean) => run(async () => {
    if (on) setState(await enablePush(snap.baby.id))
    else { await disablePush(); setState('off') }
  })
  const feedH = draft.feedH.trim() ? parseNum(draft.feedH) : null
  const feedOk = feedH == null || (feedH >= 0.5 && feedH <= 12)
  const hint = {
    unconfigured: t('Notifications are not set up for this installation yet (see the README).'),
    unsupported: t('On iPhone, notifications need iOS 16.4 or later and Lausemaus added to the Home Screen.'),
    denied: t('Notifications are turned off for Lausemaus in the iPhone settings.'),
    off: t('Turn on to get notifications on this phone, also while Lausemaus is closed.'),
    on: t('Notifications arrive on this phone, also while Lausemaus is closed.'),
  }[state]

  return (
    <section className="group">
      <SectionHead title={t('Notifications')} />
      <div className="stack">
        {(state === 'on' || state === 'off') && (
          <label className="toggle">
            <span className="row"><Bell size={18} />{t('On this phone')}</span>
            <input type="checkbox" checked={state === 'on'} disabled={busy} onChange={(e) => toggle(e.target.checked)} />
          </label>
        )}
        <p className="hint">{hint}</p>
        {state !== 'unconfigured' && (
          <div className="card stack">
            <p className="hint flush">{t('What you want to hear about (on all your phones):')}</p>
            {(Object.keys(KIND_LABELS) as NotifyKind[]).map((k) => (
              <label key={k} className="toggle">
                {t(KIND_LABELS[k])}
                <input type="checkbox" checked={draft.notify[k]} onChange={(e) => setDraft({ ...draft, notify: { ...draft.notify, [k]: e.target.checked } })} />
              </label>
            ))}
            <Field label={t('Feed reminder after (hours, shared; empty = off)')}>
              <input inputMode="decimal" value={draft.feedH} placeholder={t('off')} onChange={(e) => setDraft({ ...draft, feedH: e.target.value })} />
            </Field>
            {!feedOk && <p className="error-box">{t('Enter between 0.5 and 12 hours, or leave it empty.')}</p>}
            <label className="toggle">
              {t('Quiet hours')}
              <input type="checkbox" checked={draft.quiet} onChange={(e) => setDraft({ ...draft, quiet: e.target.checked })} />
            </label>
            {draft.quiet && (
              <div className="fields-2">
                <Field label={t('From')}><DateInput type="time" value={draft.quietFrom} onChange={(v) => setDraft({ ...draft, quietFrom: v })} /></Field>
                <Field label={t('To')}><DateInput type="time" value={draft.quietTo} onChange={(v) => setDraft({ ...draft, quietTo: v })} /></Field>
              </div>
            )}
            <button className="btn primary" disabled={busy || !feedOk} onClick={() => run(async () => {
              await savePrefs({
                ...prefs, notify: draft.notify,
                quietFrom: draft.quiet ? draft.quietFrom : null, quietTo: draft.quiet ? draft.quietTo : null,
                timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              })
              if (feedH !== settings.feedReminderH) await saveSettings({ ...settings, feedReminderH: feedH })
              ui.toast(t('Saved'))
            })}>{t('Save')}</button>
          </div>
        )}
        {error && <p className="error-box">{error}</p>}
      </div>
    </section>
  )
}

// Server backups --------------------------------------------------------------------------------

/** Nightly backups made by the server; picking one runs the usual import (a dry run first). */
export function ServerBackups({ onPick }: { onPick: (text: string) => void }) {
  const snap = useSnapshot()
  const [list, setList] = useState<ServerBackup[] | null>(null)
  const [open, setOpen] = useState(false)
  const { busy, error, run } = useRun()
  useEffect(() => {
    if (open) listServerBackups(snap.baby.id).then(setList, () => setList([]))
  }, [open, snap.baby.id])
  if (!open) return <button className="btn surface" onClick={() => setOpen(true)}><CloudDownload size={18} />{t('Restore from a nightly server backup…')}</button>
  return (
    <div className="card stack">
      {list == null ? <p className="muted small">{t('Loading…')}</p>
        : !list.length ? <p className="muted small">{t('No server backups yet. They are made every night once the scheduled jobs are set up (see the README).')}</p>
        : (
          <ul className="list plain">
            {list.map((b) => (
              <li key={b.name} className="event-row">
                <div className="grow">
                  <div className="event-title">{fmtDate(Date.parse(b.name.replace('.json', 'T12:00:00Z')))}</div>
                  {b.size != null && <div className="event-sub small">{Math.max(1, Math.round(b.size / 1024))} KB</div>}
                </div>
                <button className="btn sm" disabled={busy} onClick={() => run(async () => onPick(await downloadServerBackup(snap.baby.id, b.name)))}>{t('Check')}</button>
              </li>
            ))}
          </ul>
        )}
      {error && <p className="error-box">{error}</p>}
    </div>
  )
}

// Problems --------------------------------------------------------------------------------------

const SOURCE_LABELS: Record<ErrorReport['source'], string> = {
  app: 'App', sync: 'Sync', push: 'Notification', reminders: 'Reminders', server: 'Server',
}

/** Problems reported by both phones and the server in the last 7 days. */
export function Problems() {
  const snap = useSnapshot()
  const store = useStore()
  const ui = useUi()
  const [list, setList] = useState<ErrorReport[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    recentErrors(snap.baby.id).then((l) => { setList(l); ui.problemsSeen() }, () => setFailed(true))
  }, [snap.baby.id, ui])
  return (
    <section className="group">
      <SectionHead title={t('Problems')} />
      {failed ? <p className="hint">{t('Could not load the problem list (offline?).')}</p>
        : list == null ? <p className="hint">{t('Loading…')}</p>
        : !list.length ? <p className="hint">{t('No problems in the last 7 days.')}</p>
        : (
          <ul className="list">
            {list.map((e) => (
              <li key={e.id} className="event-row problem">
                <AlertTriangle size={18} className="warn-icon" />
                <div className="grow">
                  <div className="event-title">{e.message}</div>
                  <div className="event-sub small">
                    {fmtDateTime(Date.parse(e.createdAt))} · {t(SOURCE_LABELS[e.source] ?? e.source)}
                    {e.userId ? ` · ${store.member(e.userId)?.displayName ?? t('former caregiver')}` : ''}
                  </div>
                  {e.detail && <details><summary className="small muted">{t('Details')}</summary><pre>{e.detail}</pre></details>}
                </div>
              </li>
            ))}
          </ul>
        )}
      <p className="hint">{t('Failed syncs, crashes and notifications that could not be sent, from both phones and the server, from the last 7 days.')}</p>
    </section>
  )
}

// Account ---------------------------------------------------------------------------------------

export function Account() {
  const snap = useSnapshot()
  const store = useStore()
  const ui = useUi()
  const { busy, error, run } = useRun()
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const mismatch = repeat !== '' && repeat !== password
  /** Set once Supabase asked to confirm it's really this person (signed in more than a day ago): the emailed code. */
  const [nonce, setNonce] = useState<string | null>(null)
  const [email, setEmail] = useState<string | null>(null)
  useEffect(() => { supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? null), () => {}) }, [])
  return (
    <section className="group">
      <SectionHead title={t('Account')} />
      <div className="card stack">
        {email && <p className="muted small">{t('Signed in as {email}', { email })}</p>}
        <Field label={t('New password')}>
          <input type="password" autoComplete="new-password" minLength={PASSWORD_MIN} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label={t('Repeat new password')}>
          <input type="password" autoComplete="new-password" minLength={PASSWORD_MIN} value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        </Field>
        {mismatch && <p className="error-box">{t("The passwords don't match.")}</p>}
        <p className="muted small">{t('At least {n} characters.', { n: PASSWORD_MIN })}</p>
        {nonce !== null && (
          <>
            <p className="muted small">{t('To confirm it’s you, we emailed you a code. Enter it to change the password.')}</p>
            <Field label={t('Code from the email')}>
              <input inputMode="numeric" autoComplete="one-time-code" value={nonce} onChange={(e) => setNonce(e.target.value.trim())} />
            </Field>
          </>
        )}
        <button className="btn surface" disabled={busy || password.length < PASSWORD_MIN || password !== repeat || nonce === ''} onClick={() => run(async () => {
          const { error } = await supabase.auth.updateUser(nonce ? { password, nonce } : { password })
          if (error?.code === 'reauthentication_needed') {
            const sent = await supabase.auth.reauthenticate()
            if (sent.error) throw sent.error
            setNonce('')
            return
          }
          if (error) throw error
          await supabase.auth.signOut({ scope: 'others' }).catch(() => {})
          setPassword(''); setRepeat(''); setNonce(null)
          ui.toast(t('Password changed. Other devices are signed out.'))
        })}><KeyRound size={18} />{t('Change password')}</button>
        <button className="btn ghost danger-text" disabled={busy} onClick={async () => {
          const others = snap.members.length > 1
          if (!(await ui.confirm({
            title: t('Delete your account?'),
            message: others
              ? t('Your sign-in is deleted for good. {baby}’s entries stay for the other caregivers.', { baby: snap.baby.name })
              : t('Your sign-in and everything logged for {baby} are deleted for good. Export a backup first if you want to keep it.', { baby: snap.baby.name }),
            ok: t('Delete account'), danger: true,
          }))) return
          run(async () => {
            await disablePush().catch(() => {})
            await deleteAccount()
            await store.forget()
            await supabase.auth.signOut().catch(() => {})
          })
        }}><Trash2 size={18} />{t('Delete account')}</button>
        {error && <p className="error-box">{error}</p>}
      </div>
    </section>
  )
}
