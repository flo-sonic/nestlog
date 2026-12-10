import { useEffect, type InputHTMLAttributes, type ReactNode } from 'react'
import { ChevronDown, X } from 'lucide-react'
import { locale, t } from '../i18n'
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
type DateKind = 'date' | 'datetime-local' | 'time'

function fmtDateValue(type: DateKind, v: string): string {
  if (type === 'time') return v.slice(0, 5)
  const [day, time = ''] = v.split('T')
  const [y, m, d] = day.split('-').map(Number)
  const date = new Date(y, m - 1, d).toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' })
  return type === 'date' ? date : `${date}, ${time.slice(0, 5)}`
}

/** Date/time field that draws its own value, with the native input laid invisibly over it so a tap still opens the
 *  system picker. iOS Safari pins the native value to the top of the box whatever the CSS says, so it can't be
 *  aligned with the text inputs any other way. */
export function DateInput({ type, value, onChange, ...rest }: { type: DateKind; value: string; onChange: (v: string) => void }
  & Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'>) {
  return (
    <div className={`input date-input${rest.disabled ? ' disabled' : ''}`}>
      <span className={value ? undefined : 'unset'}>{value ? fmtDateValue(type, value) : '–'}</span>
      <input {...rest} type={type} value={value} onChange={(e) => onChange(e.target.value)}
        onClick={(e) => {
          // Touch browsers open the picker on tap anyway; with a mouse the invisible input needs a nudge.
          if (matchMedia('(pointer: fine)').matches) try { e.currentTarget.showPicker() } catch { /* unsupported */ }
        }} />
    </div>
  )
}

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
