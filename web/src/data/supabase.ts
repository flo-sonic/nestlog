import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** False until web/.env has the project URL and anon key. */
export const configured = Boolean(url && key)

export const supabase = createClient(url || 'http://localhost:54321', key || 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
})

/**
 * Tokens from a password-reset link (…/#access_token=…&refresh_token=…&type=recovery). Sessions aren't read
 * from the URL automatically, so the app picks these up itself and then asks for a new password. The hash is
 * removed at once so the tokens don't stay in the address bar or the history.
 */
function takeRecovery(): { access_token: string; refresh_token: string } | null {
  if (typeof location === 'undefined' || !location.hash.includes('type=recovery')) return null
  const p = new URLSearchParams(location.hash.slice(1))
  history.replaceState(null, '', location.pathname + location.search)
  const access_token = p.get('access_token'), refresh_token = p.get('refresh_token')
  return access_token && refresh_token ? { access_token, refresh_token } : null
}
export const recoveryTokens = takeRecovery()
