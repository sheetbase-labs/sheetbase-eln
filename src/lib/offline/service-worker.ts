import { z } from 'zod'

export const OFFLINE_SYNC_EVENT = 'sheetbase:offline-sync'
const SYNC_TAG = 'sheetbase-replay'

declare global {
  interface ServiceWorkerRegistration {
    sync?: { register: (tag: string) => Promise<void> }
  }
}

const messageValueSchema = z.unknown()

type MessageValue = z.infer<typeof messageValueSchema>

function hasMessageType<Value>(
  value: Value,
): value is Value & { type?: MessageValue } {
  return value !== null && value !== undefined && 'type' in Object(value)
}

function canUseServiceWorker(): boolean {
  return 'serviceWorker' in navigator
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    const storage = navigator.storage

    const persist = storage['persist']

    if (!z.function().safeParse(persist).success) return false

    if (await storage.persisted()) return true

    return await persist()
  } catch {
    return false
  }
}

export async function requestBackgroundSync(): Promise<boolean> {
  try {
    if (!canUseServiceWorker()) return false

    const registration = await navigator.serviceWorker.ready

    if (!registration.sync) return false
    await registration.sync.register(SYNC_TAG)

    return true
  } catch {
    return false
  }
}

export function clearOfflinePages(): void {
  try {
    navigator.serviceWorker.controller?.postMessage({
      type: 'sheetbase:clear-pages',
    })
  } catch {
    // Nothing is cached if there is no worker.
  }
}

function loadedAssetUrls(): string[] {
  return performance
    .getEntriesByType('resource')
    .map((entry) => new URL(entry.name, location.href))
    .filter((url) => url.origin === location.origin)
    .map((url) => url.pathname)
    .filter((path) => path.startsWith('/assets/'))
}

export async function startOfflineSupport(): Promise<() => void> {
  if (!canUseServiceWorker()) return () => undefined

  const onMessage = (event: MessageEvent) => {
    if (hasMessageType(event.data) && event.data.type === 'sheetbase:replay') {
      window.dispatchEvent(new Event(OFFLINE_SYNC_EVENT))
    }
  }

  navigator.serviceWorker.addEventListener('message', onMessage)

  try {
    await navigator.serviceWorker.register('/sw.js')
    const registration = await navigator.serviceWorker.ready
    registration.active?.postMessage({
      type: 'sheetbase:warm',
      urls: loadedAssetUrls(),
    })
    void requestPersistentStorage()
  } catch {
    // The app still works online without it.
  }

  return () => navigator.serviceWorker.removeEventListener('message', onMessage)
}
