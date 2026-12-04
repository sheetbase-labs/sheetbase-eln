export const OPEN_SHORTCUTS_EVENT = 'sheetbase:open-shortcuts'

export function requestShortcutsDialog(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT))
}
