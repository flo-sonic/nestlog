// Icons: Lucide line icons, plus three drawn in the same style (24px grid, 2px round strokes) for things
// Lucide doesn't have. Each event type also gets a colour so it can be recognised at a glance.

import type { CSSProperties } from 'react'
import { Activity, Baby, Milk, Moon, NotebookPen, Pill, Ruler, Soup, Star, Stethoscope, Syringe, Thermometer, type LucideIcon, type LucideProps } from 'lucide-react'
import type { EventType } from '../domain/types'

const custom = (name: string, children: JSX.Element) => {
  const Icon = ({ size = 24, strokeWidth = 2, className, ...rest }: LucideProps) => (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...(rest as object)}>
      {children}
    </svg>
  )
  Icon.displayName = name
  return Icon as unknown as LucideIcon
}

export const BabyBottle = custom('BabyBottle', (
  <>
    <path d="M10 5V4a2 2 0 0 1 4 0v1" />
    <rect x="8" y="5" width="8" height="3" rx="1" />
    <path d="M9 8v1.2a3 3 0 0 0-1 2.2V20a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-8.6a3 3 0 0 0-1-2.2V8" />
    <path d="M8 14h3M8 17.5h3" />
  </>
))

export const Diaper = custom('Diaper', (
  <>
    <path d="M3 7h18v2.5a9 9 0 0 1-6 8.5v1a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-1a9 9 0 0 1-6-8.5z" />
    <path d="M3 10.5h3M18 10.5h3" />
  </>
))

export const Tooth = custom('Tooth', (
  <path d="M7.5 3C5 3 3.5 5 3.5 7.5c0 2.2 1 3.6 1.6 5.3.6 1.8.8 4 1.4 6 .4 1.4 1 2.2 1.8 2.2 1.1 0 1.5-1.2 1.8-2.6.3-1.5.7-3.2 1.9-3.2s1.6 1.7 1.9 3.2c.3 1.4.7 2.6 1.8 2.6.8 0 1.4-.8 1.8-2.2.6-2 .8-4.2 1.4-6 .6-1.7 1.6-3.1 1.6-5.3C20.5 5 19 3 16.5 3c-1.9 0-2.8 1-4.5 1s-2.6-1-4.5-1z" />
))

export const TYPE_ICONS: Record<EventType, LucideIcon> = {
  sleep: Moon, breastfeed: Baby, bottle: BabyBottle, solids: Soup, pump: Milk, diaper: Diaper,
  growth: Ruler, medication: Pill, temperature: Thermometer, note: NotebookPen, vaccination: Syringe, checkup: Stethoscope,
  symptom: Activity, milestone: Star, tooth: Tooth,
}

/** Hue per type; CSS turns it into a tinted tile that works in light and dark mode. */
export const TYPE_HUES: Record<EventType, number> = {
  sleep: 245, breastfeed: 340, bottle: 25, solids: 135, pump: 290, diaper: 190,
  growth: 210, medication: 0, temperature: 15, note: 45, vaccination: 165, checkup: 58,
  symptom: 318, milestone: 95, tooth: 268,
}

export const hueStyle = (type: EventType) => ({ '--h': TYPE_HUES[type] }) as CSSProperties

/** Rounded, colour-tinted square with the type's icon. */
export function TypeIcon({ type, size = 'md' }: { type: EventType; size?: 'sm' | 'md' | 'lg' }) {
  const Icon = TYPE_ICONS[type]
  return (
    <span className={`type-icon ${size}`} style={hueStyle(type)} aria-hidden="true">
      <Icon size={size === 'lg' ? 26 : size === 'sm' ? 16 : 20} strokeWidth={2} />
    </span>
  )
}
