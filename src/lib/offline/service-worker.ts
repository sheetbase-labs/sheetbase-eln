export const OFFLINE_SYNC_EVENT = 'sheetbase:offline-sync'
const SYNC_TAG = 'sheetbase-replay'

declare global {
  interface ServiceWorkerRegistration {
    sync?: { register: (tag: string) => Promise<void> }
  }
}

function canUseServiceWorker(): boolean {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    const storage = navigator.storage

    // oxlint-disable-next-line anti-slop/no-runtime-typeof, typescript/no-unnecessary-condition -- DOM types require storage, but unsupported browsers omit it; reject missing/noncallable persist before invoking persisted or opening a permission prompt.
    if (!storage || typeof storage.persist !== 'function') return false

    if (await storage.persisted()) return true

    return await storage.persist()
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
    // oxlint-disable-next-line typescript/no-unnecessary-condition -- DOM types require serviceWorker, but unsupported or insecure browser contexts omit this native capability.
    navigator.serviceWorker?.controller?.postMessage({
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
    // oxlint-disable-next-line anti-slop/require-safety-comment-for-type-assertion -- This legacy native-message lookup is unchecked; preserve optional property access on non-JSON data instead of falsely claiming validation.
    if ((event.data as { type?: string } | null)?.type === 'sheetbase:replay') {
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
