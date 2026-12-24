import { useSyncExternalStore } from 'react'

const subscribe = () => () => undefined

/**
 * False in the server HTML and until React has taken over the page in the
 * browser. A control that records a choice should stay disabled until then: a
 * tap on the plain HTML is forgotten when React takes over.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
}
