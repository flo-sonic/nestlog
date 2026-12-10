// Mapping between Postgres rows (snake_case) and domain objects (camelCase).

import type { Baby, BabyEvent, EventType, Member, Revision } from '../domain/types'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>

const isoOrNull = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
const isoOf = (v: unknown) => new Date(v as string).toISOString()

export const eventToRow = (e: BabyEvent) => ({
  id: e.id, baby_id: e.babyId, type: e.type, started_at: e.startedAt, ended_at: e.endedAt,
  is_running: e.isRunning, time_zone_id: e.timeZoneId, amount_ml: e.amountMl, payload: e.payload,
  payload_version: e.payloadVersion, note: e.note, created_at: e.createdAt, created_by: e.createdBy,
  updated_at: e.updatedAt, updated_by: e.updatedBy, deleted_at: e.deletedAt, deleted_by: e.deletedBy,
})

export const eventFromRow = (r: Row): BabyEvent => ({
  id: r.id, babyId: r.baby_id, type: r.type as EventType, startedAt: isoOf(r.started_at), endedAt: isoOrNull(r.ended_at),
  isRunning: r.is_running, timeZoneId: r.time_zone_id, amountMl: Number(r.amount_ml) || 0, payload: r.payload ?? {},
  payloadVersion: r.payload_version, note: r.note, createdAt: isoOf(r.created_at), createdBy: r.created_by,
  updatedAt: isoOf(r.updated_at), updatedBy: r.updated_by, deletedAt: isoOrNull(r.deleted_at), deletedBy: r.deleted_by,
})

export const revisionToRow = (v: Revision) => ({
  id: v.id, event_id: v.eventId, baby_id: v.babyId, action: v.action, at: v.at, by: v.by, reason: v.reason, snapshot: v.snapshot,
})

export const revisionFromRow = (r: Row): Revision => ({
  id: r.id, eventId: r.event_id, babyId: r.baby_id, action: r.action, at: isoOf(r.at), by: r.by, reason: r.reason, snapshot: r.snapshot,
})

export const memberFromRow = (r: Row): Member => ({
  babyId: r.baby_id, userId: r.user_id, displayName: r.display_name, initials: r.initials,
  colorIndex: r.color_index, role: r.role, joinedAt: r.joined_at, prefs: r.prefs ?? {},
})

export const babyFromRow = (r: Row): Baby => ({
  id: r.id, name: r.name, birthDate: r.birth_date, sex: r.sex, createdAt: r.created_at, settings: r.settings ?? {},
})
