import { useEffect, useSyncExternalStore } from 'react'
import { z } from 'zod'

export const HOME_VIEWS = ['queue', 'day', 'projects'] as const

export type HomeView = (typeof HOME_VIEWS)[number]

const STORAGE_KEY = 'sheetbase.home-view'

export const homeViewSchema = z.enum(HOME_VIEWS).optional().catch(undefined)

function read(): HomeView {
  try {
    return (
      homeViewSchema.parse(globalThis.localStorage.getItem(STORAGE_KEY)) ??
      'queue'
    )
  } catch {
    return 'queue'
  }
}

function subscribe(onChange: () => void): () => void {
  globalThis.addEventListener('storage', onChange)

  return () => globalThis.removeEventListener('storage', onChange)
}

/** The tab in the address, or the one this person had open last. */
export function useHomeView(asked: HomeView | undefined): HomeView {
  const last = useSyncExternalStore(subscribe, read, (): HomeView => 'queue')

  useEffect(() => {
    if (!asked) return

    try {
      globalThis.localStorage.setItem(STORAGE_KEY, asked)
    } catch {
      // Home then opens on the work queue next time.
    }
  }, [asked])

  return asked ?? last
}
