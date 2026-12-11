// JSON backup / export format, CSV export, and import planning (upsert by id).

import type { Baby, BabyEvent, Member, Revision } from './types'

export const SCHEMA_VERSION = 1

export interface BackupFile {
  schemaVersion: number
  exportedAt: string
  exportedBy: string | null
  baby: Baby
  caregivers: Member[]
  events: BabyEvent[] // deleted ones included
  revisions: Revision[]
}

export function makeBackup(baby: Baby, members: Member[], events: BabyEvent[], revisions: Revision[],
                           exportedBy: string | null, now = Date.now()): BackupFile {
  return {
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date(now).toISOString(),
    exportedBy,
    baby,
    caregivers: members,
    events: [...events].sort((a, b) => a.startedAt.localeCompare(b.startedAt)),
    revisions: [...revisions].sort((a, b) => a.at.localeCompare(b.at)),
  }
}

export function parseBackup(text: string): BackupFile {
  const f = JSON.parse(text) as BackupFile
  if (typeof f?.schemaVersion !== 'number' || !Array.isArray(f.events)) throw new Error('Not a Lausemaus backup file.')
  if (f.schemaVersion > SCHEMA_VERSION) throw new Error(`Backup schema version ${f.schemaVersion} is newer than this app.`)
  f.revisions ??= []
  f.caregivers ??= []
  return f
}

const escapeCsv = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

/** One row per visible event: id, type, start, end, amount, author, note, payload JSON. */
export function toCsv(file: BackupFile): string {
  const names = new Map(file.caregivers.map((c) => [c.userId, c.displayName]))
  const lines = ['id,type,start,end,amount_ml,author,note,payload']
  for (const e of file.events) {
    if (e.deletedAt) continue
    lines.push([
      e.id, e.type, e.startedAt, e.endedAt ?? '', e.amountMl ? String(e.amountMl) : '',
      names.get(e.createdBy) ?? '', e.note ?? '', JSON.stringify(e.payload),
    ].map(escapeCsv).join(','))
  }
  return lines.join('\n') + '\n'
}

export interface ImportPlan {
  newEvents: BabyEvent[]
  existingEvents: number
  newRevisions: Revision[]
}

/**
 * What an import adds to `babyId`: events and revisions whose ids are not present yet. Imported rows are
 * re-pointed at the current baby, so a backup restores into a fresh account too. Authorship is kept.
 */
export function planImport(file: BackupFile, babyId: string, existingEventIds: Set<string>, existingRevisionIds: Set<string>): ImportPlan {
  const newEvents = file.events.filter((e) => !existingEventIds.has(e.id)).map((e) => ({ ...e, babyId }))
  const known = new Set([...existingEventIds, ...newEvents.map((e) => e.id)])
  const newRevisions = file.revisions
    .filter((r) => !existingRevisionIds.has(r.id) && known.has(r.eventId))
    .map((r) => ({ ...r, babyId, snapshot: r.snapshot ? { ...r.snapshot, babyId } : null }))
  return { newEvents, existingEvents: file.events.length - newEvents.length, newRevisions }
}

/** `babylog-2026-12-09-FL.json` (local date plus initials). */
export function backupFileName(at: number, initials: string, ext = 'json'): string {
  const d = new Date(at)
  const p = (n: number) => String(n).padStart(2, '0')
  return `babylog-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${initials.replace(/[^\p{L}\p{N}]/gu, '') || 'XX'}.${ext}`
}
