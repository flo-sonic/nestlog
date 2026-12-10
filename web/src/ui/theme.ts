// Light / dark / follow the phone. The choice is per device (localStorage); index.html applies it before
// first paint, this module keeps it in sync afterwards.

export type ThemePref = 'system' | 'light' | 'dark'

const KEY = 'theme'
const COLORS = { light: '#f4f4f7', dark: '#0a0a0d' }
const systemDark = window.matchMedia('(prefers-color-scheme: dark)')

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

export function setThemePref(pref: ThemePref) {
  try {
    if (pref === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, pref)
  } catch { /* private mode: applies for this session only */ }
  applyTheme(pref)
}

function applyTheme(pref = getThemePref()) {
  const theme = pref === 'system' ? (systemDark.matches ? 'dark' : 'light') : pref
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COLORS[theme])
}

systemDark.addEventListener('change', () => applyTheme())
