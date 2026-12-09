import { describe, expect, it } from 'vitest'
import { backupFileName, makeBackup, parseBackup, planImport, toCsv } from '../src/domain/backup'
import { logEvent, softDelete, updateEvent } from '../src/domain/mutations'
import type { Baby } from '../src/domain/types'
import { BABY, ctx } from './helpers'

const baby: Baby = { id: BABY, name: 'Mia', birthDate: '2026-10-01', sex: 'female', createdAt: '2026-10-01T08:00:00Z' }
const t0 = Date.parse('2026-12-08T20:00:00Z')

describe('backup and import', () => {
  const created = logEvent({ type: 'bottle', startedAt: t0, amountMl: 90, payload: {}, note: 'night feed' }, ctx())
  const edited = updateEvent(created.events[0], { ...created.events[0], amountMl: 110 }, ctx())!
  const deleted = softDelete(edited.events[0], ctx())!
  const file = parseBackup(JSON.stringify(makeBackup(baby, [], deleted.events, [...created.revisions, ...edited.revisions, ...deleted.revisions], null)))

  it('restores deleted events and their revisions into another baby', () => {
    const plan = planImport(file, 'other-baby', new Set(), new Set())
    expect(plan.newEvents).toHaveLength(1)
    expect(plan.newEvents[0]).toMatchObject({ babyId: 'other-baby', amountMl: 110, note: 'night feed' })
    expect(plan.newEvents[0].deletedAt).not.toBeNull()
    expect(plan.newRevisions.map((r) => r.action)).toEqual(['created', 'edited', 'deleted'])
  })

  it('importing the same file twice adds nothing', () => {
    const first = planImport(file, BABY, new Set(), new Set())
    const second = planImport(file, BABY, new Set(first.newEvents.map((e) => e.id)), new Set(first.newRevisions.map((r) => r.id)))
    expect(second.newEvents).toHaveLength(0)
    expect(second.newRevisions).toHaveLength(0)
    expect(second.existingEvents).toBe(1)
  })

  it('writes CSV rows for visible events with escaping', () => {
    const note = logEvent({ type: 'note', startedAt: t0, payload: {}, note: 'said "hi", smiled' }, ctx()).events[0]
    const csv = toCsv(makeBackup(baby, [], [note, deleted.events[0]], [], null))
    const lines = csv.trim().split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain('"said ""hi"", smiled"')
  })

  it('names files by local date and initials', () => {
    expect(backupFileName(Date.parse('2026-12-08T23:30:00Z'), 'FL')).toBe('babylog-2026-12-09-FL.json')
  })

  it('rejects files that are not backups', () => {
    expect(() => parseBackup('{"hello":1}')).toThrow()
  })
})
