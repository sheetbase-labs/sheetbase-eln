import { useSyncExternalStore } from 'react'

export type ClockFormat = '12h' | '24h'

let clock: ClockFormat = '24h'
const listeners = new Set<() => void>()

export function toClockFormat(value: string | undefined): ClockFormat {
  return value === '12h' ? '12h' : '24h'
}

export function getDisplayClock(): ClockFormat {
  return clock
}

export function setDisplayClock(next: string | undefined): void {
  if (typeof window === 'undefined') return
  const value = toClockFormat(next)

  if (value === clock) return
  clock = value

  for (const listener of listeners) listener()
}

export function displayHour12(): boolean {
  return clock === '12h'
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export function useDisplayClock(): ClockFormat {
  return useSyncExternalStore(subscribe, getDisplayClock, () => '24h' as const)
}

export interface ClockOption {
  hour12: boolean
}

export function clockOption(): ClockOption {
  return { hour12: displayHour12() }
}
