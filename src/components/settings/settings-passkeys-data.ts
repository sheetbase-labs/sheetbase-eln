import { useSyncExternalStore } from 'react'

export const passkeysQueryKey = ['passkeys'] as const

const subscribe = () => () => {}

export function usePasskeysSupported(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => 'PublicKeyCredential' in window,
    () => false,
  )
}
