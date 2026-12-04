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

// oxlint-disable-next-line anti-slop/no-unknown-parameters
export function filterSearch(raw: unknown) {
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

// oxlint-disable-next-line anti-slop/no-unknown-parameters
export function filterCell(value: unknown): FilterCell {
  if (Array.isArray(value)) {
    const cells = value.map(filterCell).filter((cell) => cell !== undefined)

    return cells.length > 0 ? cells.join(' ') : undefined
  }

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Narrowing stored JSON to the scalar kinds a filter compares.
  if (typeof value === 'string' || typeof value === 'number') return value

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Narrowing stored JSON to the scalar kinds a filter compares.
  if (typeof value === 'boolean') return value

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Narrowing stored JSON to an object that carries a label.
  if (typeof value === 'object' && value !== null && 'label' in value)
    return filterCell(value.label)

  return undefined
}

export function cellKind(value: FilterCell): FilterCellKind {
  if (value === null || value === undefined || value === '') return 'none'

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- The cell's declared scalar kinds are told apart here.
  if (typeof value === 'number') return 'number'

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- The cell's declared scalar kinds are told apart here.
  if (typeof value === 'boolean') return 'boolean'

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

  const { column, kind = 'text' } =
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- A column map entry is a bare column name or a column with a kind.
    typeof entry === 'string' ? { column: entry } : entry

  const value = node.value
  const text = String(listValues(value)[0] ?? '')

  switch (node.operator) {
    case 'isNull':
      return `${column}.is.null`
    case 'notNull':
      return `${column}.not.is.null`
    case 'eq':
      return kind === 'text'
        ? `${column}.ilike.${quote(pattern(text))}`
        : `${column}.eq.${quote(text)}`
    case 'neq':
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

      return items.length
        ? `${column}.in.(${items.map(quote).join(',')})`
        : undefined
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
