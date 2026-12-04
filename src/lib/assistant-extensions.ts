import type { ExtensionField } from './extensions/points'

export const EXTENSION_TOOL_PREFIX = 'plugin.'

export const MAX_WIRE_TOOL_NAME = 64

export function isExtensionToolName(name: string): boolean {
  return name.startsWith(EXTENSION_TOOL_PREFIX)
}

export interface ExtensionToolAction {
  kind: 'plugin.run'
  extensionKey: string
  operationId: string
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- The runner's input is an unparsed bag of declared values; `checkDeclaredValues` decodes it against the operation's declared fields before a read or a card can use it, and `run-client` types the same boundary.
  input: Record<string, unknown>
}

export function isExtensionToolAction(action: {
  kind: string
}): action is ExtensionToolAction {
  return action.kind === 'plugin.run'
}

export interface ExtensionToolActionResult {
  openHref?: string
}

export function describeFieldValue(
  field: Pick<ExtensionField, 'type'>,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- One declared value read out of the unparsed bag above; `checkDeclaredValues` has already accepted it against this field's declared type.
  value: unknown,
): string {
  if (value === null || value === undefined) return ''

  if (field.type === 'json') return JSON.stringify(value)

  // oxlint-disable-next-line typescript/no-base-to-string -- A `json` field returned above; every other declared type is a primitive that `checkDeclaredValues` validated, so this never stringifies an object.
  return String(value)
}
