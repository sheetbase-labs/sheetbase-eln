import type { QueryKey } from '@tanstack/react-query'

import type { ChangeEventWire } from './live-events'

// What to refetch when someone else changes something. The live-events
// coordinator handles the app-wide keys itself; a screen adds its own here,
// next to the code that fetches them, instead of in the coordinator's switch.
// `defineInstantEntity` registers its `live` keys this way, so every screen on
// the shared save path also follows other people's changes.
//
// Kept free of TanStack DB so live-events.ts (first visit) can read it.

export type LiveKeys = (event: ChangeEventWire) => readonly QueryKey[]

const byEntityType = new Map<string, Set<LiveKeys>>()

// Returns a function that takes the keys off again (tests, hot reload).
export function registerLiveKeys(
  types: readonly string[],
  keys: LiveKeys,
): () => void {
  for (const type of types) {
    const found = byEntityType.get(type) ?? new Set()
    found.add(keys)
    byEntityType.set(type, found)
  }

  return () => {
    for (const type of types) byEntityType.get(type)?.delete(keys)
  }
}

export function liveKeysFor(event: ChangeEventWire): QueryKey[] {
  return [...(byEntityType.get(event.entityType) ?? [])].flatMap((keys) => [
    ...keys(event),
  ])
}
