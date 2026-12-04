const SHELL_REFRESH_EVENT = 'sheetbase:shell-refresh'

export function requestShellRefresh() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(SHELL_REFRESH_EVENT))
}

export function registerShellRefresh(refresh: () => void) {
  window.addEventListener(SHELL_REFRESH_EVENT, refresh)

  return () => window.removeEventListener(SHELL_REFRESH_EVENT, refresh)
}
