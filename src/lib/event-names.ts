/**
 * The catalogue's event names for the browser: resolve a wire name, check that
 * an event exists, word one for a person. The full catalogue
 * (`event-catalogue.ts`) carries every feature's operation declarations, which
 * a page that only needs these answers should not download. The data is
 * `event-names.gen.ts`, written from the catalogue; `event-names.test.ts`
 * fails when it is out of date.
 */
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

/** The event by canonical name or wire name, as the catalogue's `eventByName` finds it. */
export function eventNameEntry(name: string): EventName | undefined {
  return byName.get(name) ?? byWireName.get(name)
}

/** The canonical name of a wire name; any other name passes through unchanged. */
export function resolveEventAlias(name: string): string {
  return byWireName.get(name)?.name ?? name
}

/**
 * An event in the words a scientist uses. A name the table does not know is
 * spelled out ("sheet.row.moved" becomes "Sheet row moved") rather than shown
 * as a code.
 */
export function eventLabel(name: string): string {
  const canonical = resolveEventAlias(name)
  const known = byName.get(canonical)?.label ?? extraLabels.get(canonical)

  if (known) return known
  const words = canonical.replace(/[._]+/g, ' ').trim()

  return words ? words.charAt(0).toUpperCase() + words.slice(1) : canonical
}

/** Every canonical event name a pipeline event trigger can subscribe to. */
export const PIPELINE_TRIGGER_EVENT_NAMES: readonly string[] =
  TRIGGER_EVENT_ROWS.map(([name]) => name)

const triggerGroups = new Map(TRIGGER_EVENT_ROWS)

/** The area heading a trigger event is listed under; empty for any other name. */
export function triggerEventGroup(name: string): string {
  return triggerGroups.get(name) ?? ''
}
