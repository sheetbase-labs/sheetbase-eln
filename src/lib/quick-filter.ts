import {
  andCondition,
  emptyCondition,
  emptyRoot,
} from '@sheetbase-labs/sheetbase-shared'
import type {
  ConditionNode,
  FilterNode,
  GroupNode,
  SheetbaseField,
} from '@sheetbase-labs/sheetbase-shared'

import { activeFilter } from '#/lib/list-filter'

/**
 * The fields people narrow a list by every day, most used first. A list can
 * offer a choice on any column with few values (an ID on a short list), so
 * having choices is not enough to earn a pill.
 */
const QUICK_FIELDS = ['status', 'project', 'owner', 'type', 'kind'] as const

const MAX_PILLS = 3

export type ChoiceField = SheetbaseField &
  Required<Pick<SheetbaseField, 'loadOptions'>>

function isChoice(field: SheetbaseField | undefined): field is ChoiceField {
  return field?.loadOptions !== undefined
}

export function quickFields(fields: readonly SheetbaseField[]): ChoiceField[] {
  return QUICK_FIELDS.flatMap((id) => {
    const field = fields.find((candidate) => candidate.id === id)

    return isChoice(field) ? [field] : []
  }).slice(0, MAX_PILLS)
}

const isAbout =
  (field: string) =>
  (node: FilterNode): node is ConditionNode =>
    node.type === 'condition' && node.field === field

/**
 * The one "field is value" rule a pill can stand for. Anything richer (is
 * not, two rules on the field, an "any of" filter) has no pill form and stays
 * a chip.
 */
export function pillRule(
  tree: GroupNode | undefined,
  field: string,
): ConditionNode | undefined {
  if (tree?.combinator !== 'AND') return undefined
  const rules = tree.children.filter(isAbout(field))
  const rule = rules.length === 1 ? rules.at(0) : undefined

  return rule?.operator === 'eq' ? rule : undefined
}

/** Set, change or clear a pill, leaving every other rule as it is. */
export function withPill(
  tree: GroupNode | undefined,
  field: string,
  value: string | undefined,
): GroupNode | undefined {
  const root = tree ?? emptyRoot()
  const rule = pillRule(root, field)

  const rest: GroupNode = {
    ...root,
    children: root.children.filter((child) => child !== rule),
  }

  return activeFilter(
    value
      ? andCondition(rest, { ...emptyCondition(field), operator: 'eq', value })
      : rest,
  )
}

/** The rules no pill shows, for the chips below. */
export function withoutPills(
  tree: GroupNode | undefined,
  pills: readonly string[],
): GroupNode | undefined {
  if (!tree) return undefined
  const shown = new Set(pills.map((field) => pillRule(tree, field)))

  return activeFilter({
    ...tree,
    children: tree.children.filter(
      (child) => child.type === 'group' || !shown.has(child),
    ),
  })
}
