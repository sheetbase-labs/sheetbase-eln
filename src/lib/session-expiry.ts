import { useSyncExternalStore } from 'react'

let expired = false
const listeners = new Set<() => void>()

export function markSessionExpired(): void {
  if (expired) return
  expired = true

  for (const listener of listeners) listener()
}

export function resetSessionExpired(): void {
  if (!expired) return
  expired = false

  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export function useSessionExpired(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => expired,
    () => false,
  )
}

export function signInHrefFor(path: string): string {
  const next = path.startsWith('/sign-in') ? '/' : path

  return `/sign-in?next=${encodeURIComponent(next)}`
}
