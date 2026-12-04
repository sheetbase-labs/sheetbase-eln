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

  value: unknown,
): string {
  if (value === null || value === undefined) return ''

  if (field.type === 'json') return JSON.stringify(value)

  return String(value)
}
