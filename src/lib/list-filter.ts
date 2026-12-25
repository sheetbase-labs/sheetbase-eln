import { z } from 'zod'
import { buildPredicate } from '@sheetbase-labs/sheetbase-shared'
import type {
  ConditionNode,
  FilterNode,
  GroupNode,
} from '@sheetbase-labs/sheetbase-shared'

import {
  completeFilter,
  isEmptyFilter,
  normaliseFilterParam,
} from '#/lib/search-filter'

export function filterSearch<Value>(raw: Value) {
  return { filter: normaliseFilterParam(raw) }
}

export const filterParamSchema = z
  .unknown()
  .transform((raw) => normaliseFilterParam(raw))
  .optional()

export type FilterCell = string | number | boolean | null | undefined

export type FilterRecord = Readonly<Record<string, FilterCell>>

export type FilterCellKind = 'number' | 'boolean' | 'date' | 'text' | 'none'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T|$)/

export function filterCell<Value>(value: Value): FilterCell {
  if (Array.isArray(value)) {
    const cells = value.map(filterCell).filter((cell) => cell !== undefined)

    return cells.length > 0 ? cells.join(' ') : undefined
  }

  const text = z.string().safeParse(value)
  const number = z.number().safeParse(value)

  if (text.success) return text.data

  if (number.success) return number.data

  const flag = z.boolean().safeParse(value)

  if (flag.success) return flag.data

  const record = z.record(z.string(), z.json()).safeParse(value)

  if (record.success && 'label' in record.data)
    return filterCell(record.data.label)

  return undefined
}

export function cellKind(value: FilterCell): FilterCellKind {
  if (value === null || value === undefined || value === '') return 'none'

  if (z.number().safeParse(value).success) return 'number'

  if (z.boolean().safeParse(value).success) return 'boolean'

  return ISO_DATE.test(String(value)) ? 'date' : 'text'
}

export function activeFilter(
  tree: GroupNode | null | undefined,
): GroupNode | undefined {
  return tree ? completeFilter(tree) : undefined
}

export function filterRows<T>(
  rows: readonly T[],
  tree: GroupNode | null | undefined,
  toRecord: (row: T) => FilterRecord,
): T[] {
  const active = activeFilter(tree)

  if (!active) return [...rows]
  const matches = buildPredicate(active)

  return rows.filter((row) => matches(toRecord(row)))
}

export interface PostgrestColumn {
  column: string

  kind?: 'text' | 'exact' | 'number' | 'date' | 'boolean'

  /** Choices that no single stored value stands for, each with its own test. */
  derived?: Readonly<Record<string, string>>
}

export type PostgrestColumns = Readonly<
  Record<string, PostgrestColumn | string>
>

const DAY_MS = 86_400_000

function quote(value: FilterCell): string {
  const text = String(value ?? '')

  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function pattern(text: string): string {
  return text.replace(/[*%_\\]/g, (ch) => `\\${ch}`)
}

function listValues(value: ConditionNode['value']): FilterCell[] {
  if (Array.isArray(value)) return value.map(filterCell)

  const cell = filterCell(value)

  return cell === undefined || cell === null ? [] : [cell]
}

function condition(
  node: ConditionNode,
  columns: PostgrestColumns,
  now: number,
): string | undefined {
  const entry = columns[node.field]

  if (!entry) return undefined

  const textEntry = z.string().safeParse(entry)
  let column: string
  let kind: PostgrestColumn['kind'] = 'text'
  let derived: PostgrestColumn['derived']

  if (textEntry.success) {
    column = textEntry.data
  } else {
    const columnEntry = z
      .object({
        column: z.string(),
        kind: z.enum(['text', 'exact', 'number', 'date', 'boolean']).optional(),
        derived: z.record(z.string(), z.string()).optional(),
      })
      .safeParse(entry)

    if (!columnEntry.success) return undefined

    column = columnEntry.data.column
    kind = columnEntry.data.kind ?? 'text'
    derived = columnEntry.data.derived
  }

  const value = node.value
  const text = String(listValues(value)[0] ?? '')

  const is = (item: FilterCell) =>
    derived?.[String(item)] ? `and(${derived[String(item)]})` : undefined

  switch (node.operator) {
    case 'isNull':
      return `${column}.is.null`
    case 'notNull':
      return `${column}.not.is.null`
    case 'eq':
      if (is(text)) return is(text)

      return kind === 'text'
        ? `${column}.ilike.${quote(pattern(text))}`
        : `${column}.eq.${quote(text)}`
    case 'neq':
      if (is(text)) return `not.${is(text)}`

      return kind === 'text'
        ? `${column}.not.ilike.${quote(pattern(text))}`
        : `${column}.neq.${quote(text)}`
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte':
      return `${column}.${node.operator}.${quote(text)}`
    case 'contains':
      return `${column}.ilike.${quote(`*${pattern(text)}*`)}`
    case 'startsWith':
      return `${column}.ilike.${quote(`${pattern(text)}*`)}`
    case 'endsWith':
      return `${column}.ilike.${quote(`*${pattern(text)}`)}`
    case 'in': {
      const items = listValues(value)

      if (items.length === 0) return undefined

      if (items.some(is))
        return `or(${items
          .map((item) => is(item) ?? `${column}.eq.${quote(item)}`)
          .join(',')})`

      return `${column}.in.(${items.map(quote).join(',')})`
    }

    case 'between': {
      const [low, high] = listValues(value)

      if (low === undefined || high === undefined) return undefined

      return `and(${column}.gte.${quote(low)},${column}.lte.${quote(high)})`
    }

    case 'withinLastDays': {
      const days = Number(text)

      if (!Number.isFinite(days)) return undefined

      return `${column}.gte.${quote(new Date(now - days * DAY_MS).toISOString())}`
    }

    default:
      return undefined
  }
}

function group(
  node: FilterNode,
  columns: PostgrestColumns,
  now: number,
): string | undefined {
  if (node.type === 'condition') return condition(node, columns, now)

  const parts = node.children
    .map((child) => group(child, columns, now))
    .filter((part): part is string => part !== undefined)

  if (parts.length === 0) return undefined
  const body = parts.join(',')

  if (node.combinator === 'OR') return `or(${body})`

  if (node.combinator === 'NOT') return `not.and(${body})`

  return `and(${body})`
}

export function filterToPostgrest(
  tree: GroupNode | null | undefined,
  columns: PostgrestColumns,
  now: number = Date.now(),
): string | undefined {
  const active = activeFilter(tree)

  if (!active || isEmptyFilter(active)) return undefined
  const clause = group(active, columns, now)

  if (!clause) return undefined

  return `and=(${clause})`
}
