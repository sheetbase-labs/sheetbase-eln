export type ThemePref = 'system' | 'light' | 'dark'

export const THEME_COOKIE = 'sb-theme'

export const THEME_STORAGE_KEY = 'sheetbase-theme'

export function isThemePref(value: unknown): value is ThemePref {
  return value === 'system' || value === 'light' || value === 'dark'
}

export function parseThemeCookie(
  raw: string | null | undefined,
): ThemePref | null {
  if (!raw) return null
  const match = raw.match(/(?:^|;\s*)sb-theme=(light|dark|system)(?:;|$)/)
  const value = match?.[1]

  return isThemePref(value) ? value : null
}

export function themeCookieString(pref: ThemePref): string {
  return `${THEME_COOKIE}=${pref}; path=/; max-age=31536000; samesite=lax`
}

export const themeScript = `(function(){try{var m=document.cookie.match(/(?:^|;\\s*)${THEME_COOKIE}=(light|dark|system)(?:;|$)/);var p=m?m[1]:'system';var d=p==='dark'||(p==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var e=document.documentElement;e.classList.toggle('dark',d);e.dataset.theme=d?'dark':'light';e.dataset.themePref=p;}catch(e){}})();`
