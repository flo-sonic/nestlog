// Nightly server backups written by the `cron` edge function to Storage (backups/<baby id>/<date>.json).

import { supabase } from './supabase'

export interface ServerBackup { name: string; size: number | null }

export async function listServerBackups(babyId: string): Promise<ServerBackup[]> {
  const { data, error } = await supabase.storage.from('backups').list(babyId, { limit: 40, sortBy: { column: 'name', order: 'desc' } })
  if (error) throw error
  return data.filter((f) => f.name.endsWith('.json')).map((f) => ({ name: f.name, size: (f.metadata?.size as number | undefined) ?? null }))
}

export async function downloadServerBackup(babyId: string, name: string): Promise<string> {
  const { data, error } = await supabase.storage.from('backups').download(`${babyId}/${name}`)
  if (error) throw error
  return data.text()
}
