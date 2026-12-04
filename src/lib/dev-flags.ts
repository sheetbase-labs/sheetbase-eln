import { useSyncExternalStore } from 'react'
import { z } from 'zod'

export const devFlags = [
  {
    key: 'liveUpdates',
    label: 'Live updates',
    hint: 'Changes from other people stream in. Off stops the event stream.',
  },
  {
    key: 'collaboration',
    label: 'Real-time collaboration',
    hint: 'Shared cursors and comments. Off hides them even where the deployment has them.',
  },
] as const

export type DevFlagKey = (typeof devFlags)[number]['key']

export type DevFlagOverrides = Partial<Record<DevFlagKey, boolean>>

const STORAGE_KEY = 'sb-dev-flags'
const listeners = new Set<() => void>()

let active = false
let overrides: DevFlagOverrides = {}
let loaded = false

const storedOverrides = z.looseObject({})

const storedFlag = z.boolean()

export function parseOverrides(raw: string | null): DevFlagOverrides {
  if (!raw) return {}

  try {
    const stored = storedOverrides.safeParse(JSON.parse(raw))
    const out: DevFlagOverrides = {}

    if (!stored.success) return out

    for (const { key } of devFlags) {
      const value = storedFlag.safeParse(stored.data[key]).data

      if (value !== undefined) out[key] = value
    }

    return out
  } catch {
    return {}
  }
}

function load() {
  if (loaded || typeof window === 'undefined') return
  loaded = true

  try {
    overrides = parseOverrides(localStorage.getItem(STORAGE_KEY))
  } catch {
    /* blocked storage: start with no overrides */
  }
}

function emit() {
  listeners.forEach((l) => l())
}

function subscribe(cb: () => void) {
  load()
  listeners.add(cb)

  return () => {
    listeners.delete(cb)
  }
}

export function devFlagValue(key: DevFlagKey): boolean {
  load()

  return active ? (overrides[key] ?? true) : true
}

export function useDevFlag(key: DevFlagKey): boolean {
  return useSyncExternalStore(
    subscribe,
    () => devFlagValue(key),
    () => true,
  )
}

export function useDevFlagOverrides(): DevFlagOverrides {
  return useSyncExternalStore(
    subscribe,
    () => {
      load()

      return overrides
    },
    () => ({}),
  )
}

export function setDevFlagsActive(next: boolean) {
  load()

  if (active === next) return
  active = next
  emit()
}

export function setDevFlag(key: DevFlagKey, value: boolean | undefined) {
  load()
  const next = { ...overrides }

  if (value === undefined) delete next[key]
  else next[key] = value
  overrides = next

  try {
    if (Object.keys(next).length) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } else {
      localStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    /* the change lasts for this page */
  }

  emit()
}
