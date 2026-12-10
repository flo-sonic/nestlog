// Membership lookup and the onboarding RPCs. The last known membership is cached so the app opens offline.

import { get, set } from 'idb-keyval'
import type { BabySettings, MemberPrefs } from '../domain/settings'
import type { Baby, BabySex, Member } from '../domain/types'
import { babyFromRow, memberFromRow } from './rows'
import { supabase } from './supabase'

export interface Household { baby: Baby; me: Member; members: Member[] }

const cacheKey = (userId: string) => `babylog:household:${userId}`

/** The baby the user belongs to (first one if several), or null if they still need onboarding. */
export async function loadHousehold(userId: string): Promise<Household | null> {
  try {
    const mine = await supabase.from('members').select('*').eq('user_id', userId).order('joined_at').limit(1)
    if (mine.error) throw mine.error
    if (!mine.data.length) return null
    const babyId = mine.data[0].baby_id as string
    const [baby, members] = await Promise.all([
      supabase.from('babies').select('*').eq('id', babyId).single(),
      supabase.from('members').select('*').eq('baby_id', babyId).order('joined_at'),
    ])
    if (baby.error) throw baby.error
    if (members.error) throw members.error
    const all = members.data.map(memberFromRow)
    const h: Household = { baby: babyFromRow(baby.data), me: all.find((m) => m.userId === userId)!, members: all }
    await set(cacheKey(userId), h).catch(() => {})
    return h
  } catch (err) {
    const cached = await get<Household>(cacheKey(userId)).catch(() => undefined)
    if (cached) return cached
    throw err
  }
}

export interface Profile { displayName: string; initials: string; colorIndex: number }

export async function createBaby(name: string, birthDate: string, sex: BabySex, p: Profile): Promise<void> {
  const { error } = await supabase.rpc('create_baby', {
    p_name: name, p_birth_date: birthDate, p_sex: sex,
    p_display_name: p.displayName, p_initials: p.initials, p_color_index: p.colorIndex,
  })
  if (error) throw error
}

export async function joinBaby(code: string, p: Profile): Promise<void> {
  const { error } = await supabase.rpc('join_baby', {
    p_code: code, p_display_name: p.displayName, p_initials: p.initials, p_color_index: p.colorIndex,
  })
  if (error) throw error
}

export async function createInvite(babyId: string): Promise<string> {
  const { data, error } = await supabase.rpc('create_invite', { p_baby_id: babyId })
  if (error) throw error
  return data as string
}

export async function updateProfile(babyId: string, userId: string, p: Profile): Promise<void> {
  const { error } = await supabase.from('members')
    .update({ display_name: p.displayName, initials: p.initials.toUpperCase().slice(0, 2), color_index: p.colorIndex })
    .eq('baby_id', babyId).eq('user_id', userId)
  if (error) throw error
}

export async function updateBaby(b: Baby): Promise<void> {
  const { error } = await supabase.from('babies').update({ name: b.name, birth_date: b.birthDate, sex: b.sex }).eq('id', b.id)
  if (error) throw error
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return ''
  return (parts.length > 1 ? parts[0][0] + parts.at(-1)![0] : parts[0].slice(0, 2)).toUpperCase()
}

/** Shared settings; the whole object is written, so pass the current settings with the change applied. */
export async function updateBabySettings(babyId: string, settings: BabySettings): Promise<void> {
  const { error } = await supabase.from('babies').update({ settings }).eq('id', babyId)
  if (error) throw error
}

export async function updateMemberPrefs(babyId: string, userId: string, prefs: MemberPrefs): Promise<void> {
  const { error } = await supabase.from('members').update({ prefs }).eq('baby_id', babyId).eq('user_id', userId)
  if (error) throw error
}

export interface Invite { code: string; expiresAt: string }

/** Codes not used yet and still valid. */
export async function openInvites(babyId: string): Promise<Invite[]> {
  const { data, error } = await supabase.from('invites').select('code, expires_at')
    .eq('baby_id', babyId).is('used_by', null).gt('expires_at', new Date().toISOString()).order('expires_at')
  if (error) throw error
  return data.map((r) => ({ code: r.code as string, expiresAt: r.expires_at as string }))
}

export async function revokeInvite(code: string): Promise<void> {
  const { error } = await supabase.from('invites').delete().eq('code', code)
  if (error) throw error
}

/** Owner only: takes another caregiver out of this baby. */
export async function removeMember(babyId: string, userId: string): Promise<void> {
  const { error } = await supabase.rpc('remove_member', { p_baby_id: babyId, p_user_id: userId })
  if (error) throw error
}

/** Leaves this baby; as the last caregiver this deletes the baby and all entries. */
export async function leaveBaby(babyId: string): Promise<void> {
  const { error } = await supabase.rpc('leave_baby', { p_baby_id: babyId })
  if (error) throw error
}

/** Leaves every baby and deletes the sign-in for good. */
export async function deleteAccount(): Promise<void> {
  const { error } = await supabase.rpc('delete_account')
  if (error) throw error
}
