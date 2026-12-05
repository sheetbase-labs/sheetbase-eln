import { z } from 'zod'

import type { ChartColumn, ChartSpec } from './chart-spec'
import { chartUsedFieldIds } from './chart-data'
import type { JsonValue } from './workspace-admin'

export interface FieldMatch {
  fromFieldId: string
  fromLabel: string
  toFieldId: string
  toLabel: string

  by: 'same' | 'label'
}

export interface RebindResult {
  spec: ChartSpec | null
  matches: FieldMatch[]

  unmatched: string[]
}

const norm = (label: string) => label.trim().toLowerCase().replace(/\s+/g, ' ')

function firstBy<T>(
  rows: readonly T[],
  key: (row: T) => string,
): Map<string, T> {
  const index = new Map<string, T>()

  for (const row of rows) {
    const value = key(row)

    if (!index.has(value)) index.set(value, row)
  }

  return index
}

const chartSpecValue = z.custom<ChartSpec>(
  (value) => z.record(z.string(), z.json()).safeParse(value).success,
)

export function specFieldIds(spec: ChartSpec): string[] {
  return [
    ...new Set([
      ...chartUsedFieldIds(spec),
      ...spec.filters.map((filter) => filter.fieldId),
    ]),
  ]
}

function replaceIds(
  value: JsonValue,
  map: ReadonlyMap<string, string>,
): JsonValue {
  const text = z.string().safeParse(value)

  if (text.success) return map.get(text.data) ?? text.data

  if (Array.isArray(value)) return value.map((item) => replaceIds(item, map))

  const object = z.record(z.string(), z.json()).safeParse(value)

  if (object.success) {
    return Object.fromEntries(
      Object.entries(object.data).map(([key, inner]) => [
        key,
        replaceIds(inner, map),
      ]),
    )
  }

  return value
}

export function rebindSpec(
  spec: ChartSpec,
  sourceColumns: readonly ChartColumn[],
  target: { datasetId: string; columns: readonly ChartColumn[] },
): RebindResult {
  const matches: FieldMatch[] = []
  const unmatched: string[] = []

  const sourceById = firstBy(sourceColumns, (column) => column.id)
  const targetById = firstBy(target.columns, (column) => column.id)

  const targetByLabel = firstBy(
    target.columns,
    (column) => `${norm(column.label)}\u0000${column.logicalType}`,
  )

  for (const fieldId of specFieldIds(spec)) {
    const from = sourceById.get(fieldId)
    const same = targetById.get(fieldId)

    const byLabel = from
      ? targetByLabel.get(`${norm(from.label)}\u0000${from.logicalType}`)
      : undefined

    const to = same ?? byLabel

    if (!to) {
      unmatched.push(from?.label ?? fieldId)
      continue
    }

    matches.push({
      fromFieldId: fieldId,
      fromLabel: from?.label ?? fieldId,
      toFieldId: to.id,
      toLabel: to.label,
      by: same ? 'same' : 'label',
    })
  }

  if (unmatched.length > 0) return { spec: null, matches, unmatched }
  const map = new Map(matches.map((m) => [m.fromFieldId, m.toFieldId]))

  const moved = chartSpecValue.parse(replaceIds(z.json().parse(spec), map))

  return {
    spec: { ...moved, datasets: [{ datasetId: target.datasetId }] },
    matches,
    unmatched,
  }
}
