import {
  EVENT_NAME_ROWS,
  EXTRA_EVENT_LABELS,
  TRIGGER_EVENT_ROWS,
} from './event-names.gen'

interface EventName {
  readonly name: string
  readonly wireName: string | null
  readonly label: string
}

const byName = new Map<string, EventName>()
const byWireName = new Map<string, EventName>()
const extraLabels = new Map(EXTRA_EVENT_LABELS)

for (const [name, wireName, label] of EVENT_NAME_ROWS) {
  const row = { name, wireName, label }

  byName.set(name, row)

  if (wireName !== null) byWireName.set(wireName, row)
}

export function eventNameEntry(name: string): EventName | undefined {
  return byName.get(name) ?? byWireName.get(name)
}

export function resolveEventAlias(name: string): string {
  return byWireName.get(name)?.name ?? name
}

export function eventLabel(name: string): string {
  const canonical = resolveEventAlias(name)
  const known = byName.get(canonical)?.label ?? extraLabels.get(canonical)

  if (known) return known
  const words = canonical.replace(/[._]+/g, ' ').trim()

  return words ? words.charAt(0).toUpperCase() + words.slice(1) : canonical
}

export const PIPELINE_TRIGGER_EVENT_NAMES: readonly string[] =
  TRIGGER_EVENT_ROWS.map(([name]) => name)

const triggerGroups = new Map(TRIGGER_EVENT_ROWS)

export function triggerEventGroup(name: string): string {
  return triggerGroups.get(name) ?? ''
}
