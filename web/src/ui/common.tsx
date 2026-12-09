import { useEffect, type ReactNode } from 'react'
import { t } from '../i18n'
import type { Member } from '../domain/types'
import { MEMBER_COLORS } from './format'

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="link" onClick={onClose}>{t('Close')}</button>
        </div>
        <div className="sheet-body">{children}</div>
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

export const TIME_CHIPS = [0, 5, 10, 15]

/** "Now, −5, −10, −15 min" quick time picker; value is minutes ago. */
export function TimeChips({ value, onChange }: { value: number; onChange: (m: number) => void }) {
  return (
    <div className="chips" role="radiogroup" aria-label={t('When')}>
      {TIME_CHIPS.map((m) => (
        <button key={m} role="radio" aria-checked={value === m} className={`chip ${value === m ? 'on' : ''}`} onClick={() => onChange(m)}>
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
    <div className="segmented">
      {options.map((o) => (
        <button key={o} type="button" className={o === value ? 'on' : ''} onClick={() => onChange(o)}>{label(o)}</button>
      ))}
    </div>
  )
}
