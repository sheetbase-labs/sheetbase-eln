import { useSyncExternalStore } from 'react'

/**
 * Records a background change is about to take off the list they are on
 * (archived, restored). The list hides them at once and the task brings the
 * real change in behind; when the task ends the hold goes and the list
 * refetches, so a record that failed comes back.
 */
const holds = new Map<string, ReadonlySet<string>>()
const listeners = new Set<() => void>()

let snapshot: ReadonlySet<string> = new Set()

function publish(): void {
  const next = new Set<string>()

  for (const ids of holds.values()) for (const id of ids) next.add(id)
  snapshot = next

  for (const listener of listeners) listener()
}

export function holdRecords(taskId: string, ids: Iterable<string>): void {
  holds.set(taskId, new Set(ids))
  publish()
}

export function releaseRecords(taskId: string): void {
  if (holds.delete(taskId)) publish()
}

export function heldTaskIds(): string[] {
  return [...holds.keys()]
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function useHeldRecordIds(): ReadonlySet<string> {
  return useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => snapshot,
  )
}

/** The rows without the ones a background change is taking off this list. */
export function useWithoutHeld<T>(rows: T[], idOf: (row: T) => string): T[] {
  const held = useHeldRecordIds()

  if (held.size === 0) return rows

  return rows.filter((row) => !held.has(idOf(row)))
}
