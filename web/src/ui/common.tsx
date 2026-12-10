import { useEffect, type ReactNode } from 'react'
import { ChevronDown, X } from 'lucide-react'
import { t } from '../i18n'
import type { Member } from '../domain/types'
import { MEMBER_COLORS } from './format'

let locks = 0

/** Bottom sheet on phones, centred dialog on wide screens. The body scrolls; `footer` stays put. */
export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  useEffect(() => {
    if (locks++ === 0) document.body.classList.add('locked')
    return () => { if (--locks === 0) document.body.classList.remove('locked') }
  }, [])
  return (
    <div className="overlay" onClick={onClose}>
      <div className={`sheet ${footer ? 'has-foot' : ''}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" />
        <div className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('Close')}><X size={18} strokeWidth={2.5} /></button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>
  )
}

export function Avatar({ member }: { member: Member | undefined }) {
  if (!member) return null
  return (
    <span className="avatar" title={member.displayName} style={{ background: MEMBER_COLORS[member.colorIndex % MEMBER_COLORS.length] }}>
      {member.initials}
    </span>
  )
}

/** Labelled form field. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
    </label>
  )
}

/** Same, for controls that aren't a single input (a label element would forward taps to the first button). */
export function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field" role="group" aria-label={label}>
      <span className="field-label">{label}</span>
      {children}
    </div>
  )
}

export function Select<T extends string>({ value, options, onChange, label }: {
  value: T; options: readonly T[]; onChange: (v: T) => void; label: (v: T) => string
}) {
  return (
    <div className="select">
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => <option key={o} value={o}>{label(o)}</option>)}
      </select>
      <ChevronDown size={18} />
    </div>
  )
}

export const TIME_CHIPS = [0, 5, 10, 15]

/** "Now, −5, −10, −15 min" quick time picker; value is minutes ago. */
export function TimeChips({ value, onChange }: { value: number; onChange: (m: number) => void }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={t('When')}>
      {TIME_CHIPS.map((m) => (
        <button key={m} type="button" role="radio" aria-checked={value === m} className={value === m ? 'on' : ''} onClick={() => onChange(m)}>
          {m === 0 ? t('Now') : `−${m} ${t('min')}`}
        </button>
      ))}
    </div>
  )
}

export function Segmented<T extends string>({ options, value, onChange, label }: {
  options: readonly T[]; value: T; onChange: (v: T) => void; label: (v: T) => string
}) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map((o) => (
        <button key={o} type="button" role="radio" aria-checked={o === value} className={o === value ? 'on' : ''} onClick={() => onChange(o)}>{label(o)}</button>
      ))}
    </div>
  )
}

export function SectionHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="section-head">
      <h3 className="section-title">{title}</h3>
      {children}
    </div>
  )
}
