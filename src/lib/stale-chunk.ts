import { t } from '#/copy'

const RELOAD_KEY = 'sheetbase.stale-chunk-reload'
const RELOAD_WINDOW_MS = 30_000

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- A failed import is a caught throw, untyped by definition.
export function isStaleChunkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : ''

  return /dynamically imported module|importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(
    message,
  )
}

export function staleChunkMessage(): string {
  return t('notebook.assistantPanel.proposal.updated')
}

export function isStaleChunkReason(reason: string): boolean {
  return reason.includes(staleChunkMessage())
}

export function reloadForNewVersion(): boolean {
  if (typeof window === 'undefined') return false

  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_KEY) ?? 0)

    if (Date.now() - last < RELOAD_WINDOW_MS) return false
    window.sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
  } catch {
    // Storage can be blocked; reload anyway, once, below.
  }

  window.location.reload()

  return true
}

export async function loadChunk<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (first) {
    if (!isStaleChunkError(first)) throw first

    await new Promise((resolve) => setTimeout(resolve, 400))

    try {
      return await load()
    } catch (second) {
      if (!isStaleChunkError(second)) throw second
      reloadForNewVersion()
      throw new Error(staleChunkMessage())
    }
  }
}

export function installStaleChunkReload(): () => void {
  const handler = (event: Event) => {
    if (reloadForNewVersion()) event.preventDefault()
  }

  window.addEventListener('vite:preloadError', handler)

  return () => window.removeEventListener('vite:preloadError', handler)
}
