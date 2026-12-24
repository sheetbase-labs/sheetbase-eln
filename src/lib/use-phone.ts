import { useSyncExternalStore } from 'react'

export const PHONE_QUERY = '(max-width: 767.98px)'

function phoneQuery(): MediaQueryList | null {
  return 'matchMedia' in globalThis ? globalThis.matchMedia(PHONE_QUERY) : null
}

function subscribe(onChange: () => void): () => void {
  const query = phoneQuery()

  if (!query) return () => {}

  query.addEventListener('change', onChange)

  return () => query.removeEventListener('change', onChange)
}

/** Whether the screen is phone sized right now, for a one-off initial value. */
export function isPhoneNow(): boolean {
  return phoneQuery()?.matches ?? false
}

export function usePhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => phoneQuery()?.matches ?? false,
    () => false,
  )
}
