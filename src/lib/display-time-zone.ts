import { useSyncExternalStore } from 'react'

import { displayHour12 } from './display-clock'
import { dateTimeFormat } from './intl-cache'

let displayTimeZone: string | undefined
const listeners = new Set<() => void>()

export function isUsableTimeZone(
  zone: string | null | undefined,
): zone is string {
  if (!zone) return false

  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone })

    return true
  } catch {
    return false
  }
}

export function getDisplayTimeZone(): string | undefined {
  return displayTimeZone
}

export function setDisplayTimeZone(zone: string | null | undefined): void {
  if (typeof window === 'undefined') return
  const next = isUsableTimeZone(zone) ? zone : undefined

  if (next === displayTimeZone) return
  displayTimeZone = next

  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export function useDisplayTimeZone(fallback = 'UTC'): string {
  return (
    useSyncExternalStore(subscribe, getDisplayTimeZone, () => undefined) ??
    fallback
  )
}

export function formatInstant(
  iso: string | null | undefined,
  options: Intl.DateTimeFormatOptions & { zone?: boolean } = {},
): string {
  if (!iso) return '—'
  const parsed = Date.parse(iso)

  if (Number.isNaN(parsed)) return '—'
  const { zone, ...format } = options

  const resolvedFormat: Intl.DateTimeFormatOptions = {
    timeZone: getDisplayTimeZone(),
    ...format,
  }

  if (format.hour !== undefined || format.timeStyle !== undefined) {
    resolvedFormat.hour12 = displayHour12()
  }

  if (zone) resolvedFormat.timeZoneName = 'short'

  return dateTimeFormat('en-GB', resolvedFormat)
    .format(new Date(parsed))
    .replace(/\bSept\b/, 'Sep')
    .replace(/\bGMT\+0\b(?!:)/, 'GMT')
}
