import { z } from 'zod'

import type { ExtensionField } from './extensions/points'
import type { JsonObject, JsonValue } from './workspace-admin'

export const EXTENSION_TOOL_PREFIX = 'plugin.'

export const MAX_WIRE_TOOL_NAME = 64

export function isExtensionToolName(name: string): boolean {
  return name.startsWith(EXTENSION_TOOL_PREFIX)
}

export interface ExtensionToolAction {
  kind: 'plugin.run'
  extensionKey: string
  operationId: string

  input: JsonObject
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

  value: JsonValue | undefined,
): string {
  if (value === null || value === undefined) return ''

  if (field.type === 'json') return JSON.stringify(value)

  const text = z.string().safeParse(value)

  if (text.success) return text.data

  const scalar = z.union([z.number(), z.boolean()]).safeParse(value)

  return scalar.success ? String(scalar.data) : JSON.stringify(value)
}
