import { normaliseOperator } from '@sheetbase-labs/sheetbase-shared'
import type {
  Combinator,
  ConditionNode,
  FilterNode,
  FilterOperator,
  GroupNode,
} from '@sheetbase-labs/sheetbase-shared'
import { z } from 'zod'

import {
  MODEL_FIELD_PREFIX,
  parseModelFieldId,
} from '#/lib/search-model-fields'

export const SEARCH_SORTS = ['relevance', 'updated', 'created'] as const

export type SearchSort = (typeof SEARCH_SORTS)[number]

const searchSortInputSchema = z.unknown()

export function parseSearchSort(
  value: z.input<typeof searchSortInputSchema>,
): SearchSort | undefined {
  const text = z.string().safeParse(value)

  return text.success && (text.data === 'updated' || text.data === 'created')
    ? text.data
    : undefined
}

export const FILTER_MAX_DEPTH = 4
export const FILTER_MAX_CONDITIONS = 50

const COMBINATORS: readonly Combinator[] = ['AND', 'OR', 'NOT']

export function emptyFilterRoot(): GroupNode {
  return { type: 'group', id: 'n', combinator: 'AND', children: [] }
}

export function countConditions(node: FilterNode): number {
  if (node.type === 'condition') return 1

  return node.children.reduce((sum, child) => sum + countConditions(child), 0)
}

export function isEmptyFilter(
  node: FilterNode | null | undefined,
): node is null | undefined {
  return !node || countConditions(node) === 0
}

const VALUELESS_OPERATORS: ReadonlySet<string> = new Set(['isNull', 'notNull'])

function hasValue(value: ConditionNode['value']): boolean {
  if (value === undefined || value === null) return false

  const text = z.string().safeParse(value)

  if (text.success) return text.data.trim() !== ''

  if (Array.isArray(value)) return value.some(hasValue)

  return true
}

export function completeFilter(node: GroupNode): GroupNode | undefined {
  const children = node.children
    .map((child): FilterNode | undefined => {
      if (child.type === 'group') return completeFilter(child)

      return VALUELESS_OPERATORS.has(child.operator) || hasValue(child.value)
        ? child
        : undefined
    })
    .filter((child): child is FilterNode => child !== undefined)

  const next = { ...node, children }

  return countConditions(next) === 0 ? undefined : next
}

export type FilterParam =
  | { f: string; o: string; v?: ConditionNode['value'] }
  | { g: string; k: FilterParam[] }

type Compact = FilterParam

function compact(node: FilterNode): Compact | null {
  if (node.type === 'condition') {
    return node.value === undefined
      ? { f: node.field, o: node.operator }
      : { f: node.field, o: node.operator, v: node.value }
  }

  const k = node.children
    .map(compact)
    .filter((child): child is Compact => child !== null)

  return k.length ? { g: node.combinator, k } : null
}

export function encodeFilter(
  node: FilterNode | null | undefined,
): FilterParam | undefined {
  if (isEmptyFilter(node)) return undefined

  return compact(node) ?? undefined
}

const compactRecordSchema = z.record(z.string(), z.unknown())

type CompactRecord = z.infer<typeof compactRecordSchema>

const compactRecordInput = z.custom<CompactRecord>(
  (value) =>
    // Changing a filter makes the router merge the old and new value into an
    // object with no prototype, so `instanceof Object` would refuse it.
    Object(value) === value &&
    !(value instanceof Function) &&
    !Array.isArray(value),
)

type MutableCondition = {
  -readonly [K in keyof ConditionNode]: ConditionNode[K]
}

function isCombinator(value: string): value is Combinator {
  return COMBINATORS.some((combinator) => combinator === value)
}

function expand(
  raw: CompactRecord,
  path: string,
  depth: number,
  budget: { left: number },
): FilterNode | undefined {
  const combinator = z.string().safeParse(raw.g)

  if (combinator.success) {
    if (depth >= FILTER_MAX_DEPTH) return undefined

    if (!isCombinator(combinator.data)) return undefined

    const rawChildren = z.array(compactRecordInput).safeParse(raw.k)

    if (!rawChildren.success) return undefined
    const children: FilterNode[] = []

    for (const [index, child] of rawChildren.data.entries()) {
      const node = expand(child, `${path}.${index}`, depth + 1, budget)

      if (node) children.push(node)
    }

    return {
      type: 'group',
      id: `n${path}`,

      combinator: combinator.data,
      children,
    }
  }

  const field = z.string().safeParse(raw.f)
  const operatorName = z.string().safeParse(raw.o)

  if (!field.success || !operatorName.success) return undefined
  const operator = normaliseOperator(z.string().parse(raw.o))

  if (!z.string().parse(raw.f) || !operator || budget.left <= 0)
    return undefined
  budget.left -= 1

  const condition: MutableCondition = {
    type: 'condition',
    id: `n${path}`,
    field: z.string().parse(raw.f),
    operator,
  }

  if (raw.v !== undefined) condition.value = raw.v

  return condition
}

export function decodeFilter<Value>(raw: Value): GroupNode | undefined {
  let candidate: unknown = raw

  const text = z.string().safeParse(raw)

  if (text.success) {
    try {
      candidate = JSON.parse(text.data)
    } catch {
      return undefined
    }
  }

  const input = compactRecordInput.safeParse(candidate)

  if (!input.success) return undefined

  const node = expand(input.data, '', 0, { left: FILTER_MAX_CONDITIONS })

  if (!node || countConditions(node) === 0) return undefined

  return node.type === 'group'
    ? node
    : { type: 'group', id: 'n', combinator: 'AND', children: [node] }
}

export function normaliseFilterParam<Value>(
  raw: Value,
): FilterParam | undefined {
  return encodeFilter(decodeFilter(raw))
}

export function andFilters(
  a: GroupNode | null | undefined,
  b: GroupNode | null | undefined,
): GroupNode | undefined {
  if (isEmptyFilter(a)) return isEmptyFilter(b) ? undefined : b

  if (isEmptyFilter(b)) return a

  const flatten = (node: GroupNode): readonly FilterNode[] =>
    node.combinator === 'AND' ? node.children : [node]

  return {
    type: 'group',
    id: 'n',
    combinator: 'AND',
    children: [...flatten(a), ...flatten(b)],
  }
}

const RECORD_KINDS = new Set([
  'experiment',
  'protocol_template',
  'report',
  'sample',
  'material',
  'notebook_template',
  'study',
])

function routeType(condition: ConditionNode): FilterNode {
  const values = Array.isArray(condition.value)
    ? condition.value
    : condition.value === undefined
      ? []
      : [condition.value]

  const isKind = (v: ConditionNode['value']) => {
    const text = z.string().safeParse(v)

    return text.success && RECORD_KINDS.has(text.data)
  }

  const kinds = values.filter(isKind)
  const objects = values.filter((v) => !isKind(v))

  if (condition.operator !== 'eq' && condition.operator !== 'neq')
    if (condition.operator !== 'in') return condition

  if (!kinds.length) return condition
  const negate = condition.operator === 'neq'

  const parts: ConditionNode[] = [
    {
      type: 'condition',
      id: `${condition.id}k`,
      field: 'kind',
      operator: kinds.length === 1 ? 'eq' : 'in',
      value: kinds.length === 1 ? kinds[0] : kinds,
    },
  ]

  if (objects.length)
    parts.push({
      type: 'condition',
      id: `${condition.id}t`,
      field: 'type',
      operator: objects.length === 1 ? 'eq' : 'in',
      value: objects.length === 1 ? objects[0] : objects,
    })

  const matched: FilterNode =
    parts.length === 1
      ? parts[0]
      : {
          type: 'group',
          id: `${condition.id}g`,
          combinator: 'OR',
          children: parts,
        }

  return negate
    ? {
        type: 'group',
        id: `${condition.id}n`,
        combinator: 'NOT',
        children: [matched],
      }
    : matched
}

const ORDERING_OPERATORS = new Set<FilterOperator>([
  'gt',
  'gte',
  'lt',
  'lte',
  'between',
])

function numericValue(value: ConditionNode['value']): ConditionNode['value'] {
  if (Array.isArray(value)) return value.map(numericValue)

  const text = z.string().safeParse(value)

  if (!text.success || text.data.trim() === '') return value
  const n = Number(text.data)

  return Number.isFinite(n) ? n : value
}

function routeModelField(condition: ConditionNode): FilterNode {
  const model = parseModelFieldId(condition.field)

  if (!model) return condition

  const value = ORDERING_OPERATORS.has(condition.operator)
    ? numericValue(condition.value)
    : condition.value

  return {
    type: 'group',
    id: `${condition.id}m`,
    combinator: 'AND',
    children: [
      {
        type: 'condition',
        id: `${condition.id}k`,
        field: 'kind',
        operator: 'eq',
        value: model.kind,
      },
      { ...condition, field: `fields.${model.key}`, value },
    ],
  }
}

function routeNode(node: FilterNode): FilterNode {
  if (node.type === 'condition')
    return node.field === 'type'
      ? routeType(node)
      : node.field.startsWith(MODEL_FIELD_PREFIX)
        ? routeModelField(node)
        : node

  return { ...node, children: node.children.map(routeNode) }
}

type WireNode =
  | {
      type: 'condition'
      field: string
      operator: FilterOperator
      value?: ConditionNode['value']
    }
  | { type: 'group'; combinator: Combinator; children: WireNode[] }

function toWire(node: FilterNode): WireNode {
  if (node.type === 'condition') {
    const condition: Extract<WireNode, { type: 'condition' }> = {
      type: 'condition',
      field: node.field,
      operator: node.operator,
    }

    if (node.value !== undefined) condition.value = node.value

    return condition
  }

  return {
    type: 'group',
    combinator: node.combinator,
    children: node.children.map(toWire),
  }
}

export function filterToRpc(
  node: FilterNode | null | undefined,
): WireNode | undefined {
  if (isEmptyFilter(node)) return undefined

  return toWire(routeNode(node))
}

export function withoutNode(
  node: GroupNode,
  id: string,
): GroupNode | undefined {
  const children = node.children
    .filter((child) => child.id !== id)
    .map((child) =>
      child.type === 'group' ? (withoutNode(child, id) ?? null) : child,
    )
    .filter((child): child is FilterNode => child !== null)

  const next = { ...node, children }

  return countConditions(next) === 0 ? undefined : next
}
