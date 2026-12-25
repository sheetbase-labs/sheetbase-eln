import { useSyncExternalStore } from 'react'

import {
  THEME_COOKIE,
  THEME_STORAGE_KEY,
  isThemePref,
  parseThemeCookie,
  themeCookieString,
} from '#/lib/theme-cookie'
import type { ThemePref } from '#/lib/theme-cookie'

export { THEME_COOKIE, THEME_STORAGE_KEY }

export type { ThemePref }

const listeners = new Set<() => void>()

export function readStoredThemePref(): ThemePref | null {
  if (typeof document === 'undefined') return null

  try {
    const fromCookie = parseThemeCookie(document.cookie)

    if (fromCookie) return fromCookie

    const legacy = localStorage.getItem(THEME_STORAGE_KEY)

    return isThemePref(legacy) ? legacy : null
  } catch {
    return null
  }
}

export function readThemePref(): ThemePref {
  return readStoredThemePref() ?? 'system'
}

const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)'

function darkQuery(): MediaQueryList | null {
  if (!('matchMedia' in window)) return null

  return window.matchMedia(DARK_MEDIA_QUERY)
}

function prefersDark(): boolean {
  if (typeof window === 'undefined') return false

  return darkQuery()?.matches ?? false
}

export function applyThemePref(pref: ThemePref) {
  const dark = pref === 'dark' || (pref === 'system' && prefersDark())

  if (typeof document !== 'undefined') {
    const el = document.documentElement
    el.classList.toggle('dark', dark)
    el.dataset.theme = dark ? 'dark' : 'light'
    el.dataset.themePref = pref

    try {
      document.cookie = themeCookieString(pref)
    } catch {
      /* cookie writes can be blocked; the DOM still reflects the choice */
    }
  }

  try {
    localStorage.setItem(THEME_STORAGE_KEY, pref)
  } catch {
    /* private mode / disabled storage */
  }

  listeners.forEach((l) => l())
}

let installed = false

export function initTheme() {
  if (installed || typeof window === 'undefined') return
  installed = true

  if (
    readStoredThemePref() !== null &&
    parseThemeCookie(document.cookie) === null
  ) {
    applyThemePref(readThemePref())
  }

  window.addEventListener('storage', (event) => {
    if (event.key !== THEME_STORAGE_KEY) return
    const stored = parseThemeCookie(document.cookie)

    if (stored) applyThemePref(stored)
  })

  darkQuery()?.addEventListener('change', () => {
    if (readThemePref() === 'system') applyThemePref('system')
  })
}

export function subscribeTheme(cb: () => void) {
  initTheme()
  listeners.add(cb)

  return () => {
    listeners.delete(cb)
  }
}

export function useTheme() {
  const pref = useSyncExternalStore<ThemePref>(
    subscribeTheme,
    readThemePref,
    () => 'system',
  )

  return {
    pref,
    setPref: applyThemePref,
    toggle: () => applyThemePref(pref === 'dark' ? 'light' : 'dark'),
  }
}

function resolvedTheme(): 'light' | 'dark' {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

/** The theme on screen now, following the person's choice and the device. */
export function useResolvedTheme(): 'light' | 'dark' {
  return useSyncExternalStore<'light' | 'dark'>(
    subscribeTheme,
    resolvedTheme,
    () => 'light',
  )
}
