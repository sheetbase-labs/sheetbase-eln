import { getDisplayTimeZone } from '#/lib/display-time-zone'

export function defaultTimeZone(): string {
  return (
    getDisplayTimeZone() ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  )
}

export function knownTimeZones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone')
  } catch {
    return ['UTC']
  }
}
