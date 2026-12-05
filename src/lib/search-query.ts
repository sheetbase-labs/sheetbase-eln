import { parseSearchQuery } from '@sheetbase-labs/sheetbase-shared'
import type {
  ConditionNode,
  FilterNode,
  GroupNode,
  SheetbaseField,
} from '@sheetbase-labs/sheetbase-shared'
import { z } from 'zod'

import { isEmptyFilter } from '#/lib/search-filter'

export interface TypedSearch {
  q: string

  filter?: GroupNode
}

const typedName = z.string()

async function resolveValue(
  field: SheetbaseField,
  value: ConditionNode['value'],
): Promise<ConditionNode['value']> {
  const name = typedName.safeParse(value)

  if (!name.success || !field.loadOptions) return value
  const options = await field.loadOptions(name.data).catch(() => [])
  const wanted = name.data.trim().toLowerCase()

  const exact =
    options.find((o) => o.value === name.data) ??
    options.find((o) => o.label.toLowerCase() === wanted)

  if (exact) return exact.value

  return options.length === 1 && options[0] ? options[0].value : value
}

async function resolveCondition(
  node: ConditionNode,
  fields: ReadonlyMap<string, SheetbaseField>,
): Promise<ConditionNode> {
  const field = fields.get(node.field)

  if (!field?.loadOptions || node.value === undefined) return node

  const value = Array.isArray(node.value)
    ? await Promise.all(node.value.map((item) => resolveValue(field, item)))
    : await resolveValue(field, node.value)

  return { ...node, value }
}

async function resolveGroup(
  node: GroupNode,
  fields: ReadonlyMap<string, SheetbaseField>,
): Promise<GroupNode> {
  return {
    ...node,
    children: await Promise.all(
      node.children.map((child) => resolveNode(child, fields)),
    ),
  }
}

function resolveNode(
  node: FilterNode,
  fields: ReadonlyMap<string, SheetbaseField>,
): Promise<FilterNode> {
  return node.type === 'group'
    ? resolveGroup(node, fields)
    : resolveCondition(node, fields)
}

export async function parseTypedSearch(
  input: string,
  fields: readonly SheetbaseField[],
): Promise<TypedSearch> {
  const parsed = parseSearchQuery(input, fields)

  if (isEmptyFilter(parsed.filter)) return { q: parsed.text.trim() }
  const byId = new Map(fields.map((f) => [f.id, f]))
  const filter = await resolveGroup(parsed.filter, byId)

  return { q: parsed.text.trim(), filter }
}
