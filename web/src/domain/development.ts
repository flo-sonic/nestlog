// Milestones and teeth: when each one was first logged. All pure.

import { MILESTONES, readMilestone, readTooth, type Milestone, type Tooth } from './payloads'
import { ms, type BabyEvent } from './types'

const oldestFirst = (events: BabyEvent[], type: BabyEvent['type']) =>
  events.filter((e) => !e.deletedAt && e.type === type).sort((a, b) => ms(a.startedAt) - ms(b.startedAt))

export interface Milestones {
  /** The first entry for each milestone from the list. */
  reached: Map<Milestone, BabyEvent>
  /** Milestones the parents named themselves, oldest first. */
  other: BabyEvent[]
}

export function milestones(events: BabyEvent[]): Milestones {
  const reached = new Map<Milestone, BabyEvent>()
  const other: BabyEvent[] = []
  for (const e of oldestFirst(events, 'milestone')) {
    const m = readMilestone(e.payload).milestone
    if (m === 'other') other.push(e)
    else if (!reached.has(m)) reached.set(m, e)
  }
  return { reached, other }
}

/** The order primary teeth usually come through in: lower front teeth first, second molars last. */
export const ERUPTION_ORDER: Tooth[] = [
  '71', '81', '51', '61', '52', '62', '72', '82', '54', '64', '74', '84', '53', '63', '73', '83', '75', '85', '55', '65',
]

/** The first milestone from the list that hasn't been logged yet. */
export function nextMilestone(events: BabyEvent[]): Milestone {
  const { reached } = milestones(events)
  return MILESTONES.find((m) => m !== 'other' && !reached.has(m)) ?? 'other'
}

/** The tooth that usually comes next. */
export function nextTooth(events: BabyEvent[]): Tooth {
  const have = teeth(events)
  return ERUPTION_ORDER.find((x) => !have.has(x)) ?? ERUPTION_ORDER[0]
}

/** The first entry for each tooth that has come through. */
export function teeth(events: BabyEvent[]): Map<Tooth, BabyEvent> {
  const out = new Map<Tooth, BabyEvent>()
  for (const e of oldestFirst(events, 'tooth')) {
    const tooth = readTooth(e.payload).tooth
    if (!out.has(tooth)) out.set(tooth, e)
  }
  return out
}
