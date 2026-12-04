import { z } from 'zod'

import { CHART_PALETTE, CHART_SPEC_VERSION } from './chart-spec'
import type { ChartColumn, ChartSpec } from './chart-spec'
import type { DatasetCellInput, DatasetRowInput } from './dataset-product'
import { CHART_ROW_ID_KEY } from './visualisation-pipeline'

export const COMPARATIVE_VIEW_TYPES = ['time_series', 'distribution'] as const

export type ComparativeViewType = (typeof COMPARATIVE_VIEW_TYPES)[number]

export const COMPARATIVE_VIEW_CONFIG_VERSION = 1 as const

export const COMPARATIVE_VIEW_MISSING_LABEL = '(missing)'

export interface ComparativeViewConfig {
  configVersion: typeof COMPARATIVE_VIEW_CONFIG_VERSION
  datasetId: string

  versionId: string | null
  viewType: ComparativeViewType

  timeField: string | null

  valueField: string

  groupBy: string[]

  facetBy: string | null
}

export interface ComparativeGroupStats {
  n: number
  min: number
  max: number
  mean: number
  median: number
}

export interface ComparativeGroup {
  key: string
  label: string

  facet: string | null

  count: number

  nullCount: number

  values: number[]
  stats: ComparativeGroupStats | null
}

export interface ComparativeViewGroups {
  groups: ComparativeGroup[]

  emptyGroupKeys: string[]
  totalRows: number

  droppedNullValues: number
}

const nonEmptyText = z.string().refine((text) => text.trim().length > 0)

function isNonEmptyString(v: unknown): v is string {
  return nonEmptyText.safeParse(v).success
}

export function validateComparativeViewConfig(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- This validator's whole job is to vet a config that arrives unparsed from storage or a caller; it decodes that value with the record schema below before reading any field.
  config: unknown,
): string[] {
  const parsedConfig = z.record(z.string(), z.unknown()).safeParse(config)

  if (!parsedConfig.success) return ['config must be an object']

  const errors: string[] = []
  const c = parsedConfig.data

  if (c.configVersion !== COMPARATIVE_VIEW_CONFIG_VERSION) {
    errors.push(
      `config.configVersion must be ${COMPARATIVE_VIEW_CONFIG_VERSION}`,
    )
  }

  if (!isNonEmptyString(c.datasetId)) {
    errors.push('config.datasetId is required')
  }

  if (
    c.versionId !== null &&
    c.versionId !== undefined &&
    !isNonEmptyString(c.versionId)
  ) {
    errors.push('config.versionId must be a stable version ID or null')
  }

  if (c.viewType !== 'time_series' && c.viewType !== 'distribution') {
    errors.push(
      `config.viewType must be one of ${COMPARATIVE_VIEW_TYPES.join(', ')}`,
    )
  }

  if (c.viewType === 'time_series' && !isNonEmptyString(c.timeField)) {
    errors.push('config.timeField is required for time_series views')
  }

  if (!isNonEmptyString(c.valueField)) {
    errors.push('config.valueField is required')
  }

  if (!Array.isArray(c.groupBy) || c.groupBy.length === 0) {
    errors.push('config.groupBy must list at least one explicit field')
  } else {
    c.groupBy.forEach((field, i) => {
      if (!isNonEmptyString(field)) {
        errors.push(`config.groupBy[${i}] must be an explicit field ID`)
      }
    })
    const seen = new Set<string>()

    for (const field of c.groupBy) {
      if (nonEmptyText.safeParse(field).success) {
        if (seen.has(field)) errors.push(`config.groupBy duplicates ${field}`)
        seen.add(field)
      }
    }
  }

  if (c.facetBy !== null && c.facetBy !== undefined) {
    if (!isNonEmptyString(c.facetBy)) {
      errors.push('config.facetBy must be an explicit field ID or null')
    } else if (Array.isArray(c.groupBy) && c.groupBy.includes(c.facetBy)) {
      errors.push('config.facetBy must not duplicate a groupBy field')
    }
  }

  return errors
}

export function toComparableNumber(value: DatasetCellInput): number | null {
  const number = z.number().safeParse(value)

  if (number.success) return number.data

  const text = z.string().safeParse(value)

  if (text.success && text.data.trim() !== '') {
    const n = Number(text.data)

    return Number.isFinite(n) ? n : null
  }

  const flag = z.boolean().safeParse(value)

  if (flag.success) return flag.data ? 1 : 0

  return null
}

export function summarizeValues(
  values: number[],
): ComparativeGroupStats | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const sum = sorted.reduce((acc, v) => acc + v, 0)
  const mid = Math.floor(sorted.length / 2)

  const median =
    sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2

  return {
    n: sorted.length,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    mean: sum / sorted.length,
    median,
  }
}

function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

export interface GroupedRows {
  key: string
  label: string
  rowIndexes: number[]
}

export function groupRowsByFields(
  rows: DatasetRowInput[],
  fieldIds: string[],
): GroupedRows[] {
  const groups = new Map<string, { label: string; rowIndexes: number[] }>()
  rows.forEach((row, index) => {
    const parts = fieldIds.map((fieldId) => {
      const v = row[fieldId]

      // oxlint-disable-next-line typescript/no-base-to-string -- Group identity has always been a cell's native string form; JSON encoding would split or rename existing groups of array- and object-valued cells.
      return v === null || v === undefined ? null : String(v)
    })

    const key = JSON.stringify(parts)

    const label = parts
      .map((part) => (part === null ? COMPARATIVE_VIEW_MISSING_LABEL : part))
      .join(' · ')

    const existing = groups.get(key)

    if (existing) existing.rowIndexes.push(index)
    else groups.set(key, { label, rowIndexes: [index] })
  })

  return [...groups.entries()]
    .sort(([a], [b]) => compareKeys(a, b))
    .map(([key, group]) => ({ key, ...group }))
}

// oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- The name is this module's published comparative-view API (the compare screen and its tests call it) and states its domain role: shaping canonical rows into inspection groups, not a structural description.
export function shapeComparativeView(
  rows: DatasetRowInput[],
  config: ComparativeViewConfig,
  opts?: { expectedKeys?: Array<{ key: string; label: string }> },
): ComparativeViewGroups {
  const grouped = groupRowsByFields(rows, config.groupBy)
  const byKey = new Map(grouped.map((g) => [g.key, g]))
  const expected = opts?.expectedKeys ?? []
  const emptyGroupKeys: string[] = []

  for (const { key } of expected) {
    if (!byKey.has(key)) emptyGroupKeys.push(key)
  }

  const orderedKeys = [
    ...grouped.map((g) => g.key),
    ...emptyGroupKeys.sort(compareKeys),
  ]

  let droppedNullValues = 0

  const groups: ComparativeGroup[] = orderedKeys.map((key) => {
    const group = byKey.get(key)
    const rowIndexes = group?.rowIndexes ?? []

    const label =
      group?.label ?? expected.find((e) => e.key === key)?.label ?? key

    const values: number[] = []
    let nullCount = 0
    let facet: string | null = null
    const facetParts = new Set<string | null>()

    for (const index of rowIndexes) {
      const row = rows[index]

      if (config.facetBy) {
        const raw = row[config.facetBy]
        // oxlint-disable-next-line typescript/no-base-to-string -- A facet identity has always been the cell's native string form; JSON encoding would rename existing facets.
        facetParts.add(raw === null || raw === undefined ? null : String(raw))
      }

      const v = toComparableNumber(row[config.valueField])

      if (v === null) nullCount++
      else values.push(v)
    }

    if (config.facetBy) {
      if (facetParts.size === 1) {
        const sole = [...facetParts][0]
        facet = sole ?? COMPARATIVE_VIEW_MISSING_LABEL
      } else {
        facet = null
      }
    }

    droppedNullValues += nullCount

    return {
      key,
      label,
      facet,
      count: rowIndexes.length,
      nullCount,
      values,
      stats: summarizeValues(values),
    }
  })

  return { groups, emptyGroupKeys, totalRows: rows.length, droppedNullValues }
}

function columnLabel(
  columns: ChartColumn[] | undefined,
  fieldId: string,
): string {
  return columns?.find((c) => c.id === fieldId)?.label ?? fieldId
}

export function promoteToChartSpec(
  config: ComparativeViewConfig,
  columns?: ChartColumn[],
): ChartSpec {
  const errors = validateComparativeViewConfig(config)

  if (errors.length > 0) {
    throw new Error(`Invalid comparative view config: ${errors.join('; ')}`)
  }

  const seriesField = config.groupBy[0] ?? null
  const facetField = config.facetBy ?? null
  const yLabel = columnLabel(columns, config.valueField)

  if (config.viewType === 'distribution') {
    const seriesLabel = seriesField ? columnLabel(columns, seriesField) : 'all'

    return {
      specVersion: CHART_SPEC_VERSION,
      type: 'box',
      datasets: [{ datasetId: config.datasetId }],
      fields: {
        x: null,
        y: { fieldId: config.valueField },
        series: seriesField ? { fieldId: seriesField } : null,
        color: null,
        size: null,
        facet: facetField ? { fieldId: facetField } : null,
      },
      filters: [],
      transformations: [],
      typeParams: {},
      display: {
        axes: {
          x: { label: seriesLabel, scale: 'linear' },
          y: { label: yLabel, scale: 'linear' },
        },
        series: [{ identifier: 'all', label: 'all', color: CHART_PALETTE[0] }],
        legend: { visible: true },
      },
      overlays: { errorBars: null },
    }
  }

  // SAFETY: validateComparativeViewConfig above rejects a time_series config whose timeField is not a non-blank string, and the distribution branch returned already.
  const xField = config.timeField as string

  return {
    specVersion: CHART_SPEC_VERSION,
    type: 'line',
    datasets: [{ datasetId: config.datasetId }],
    fields: {
      x: { fieldId: xField },
      y: { fieldId: config.valueField },
      series: seriesField ? { fieldId: seriesField } : null,
      color: null,
      size: null,
      facet: facetField ? { fieldId: facetField } : null,
    },
    filters: [],
    transformations: [],
    typeParams: {},
    display: {
      axes: {
        x: { label: columnLabel(columns, xField), scale: 'linear' },
        y: { label: yLabel, scale: 'linear' },
      },
      series: [{ identifier: 'all', label: 'all', color: CHART_PALETTE[0] }],
      legend: { visible: true },
    },
    overlays: { errorBars: null },
  }
}

const NUMERIC_TYPES: ReadonlySet<string> = new Set(['decimal', 'integer'])

const GROUPABLE_TYPES: ReadonlySet<string> = new Set([
  'category',
  'text',
  'boolean',
])

export function buildDefaultComparativeViewConfig(source: {
  datasetId: string
  versionId?: string | null
  columns: Array<{ id: string; logicalType: string }>
}): ComparativeViewConfig | null {
  const numerics = source.columns.filter((c) =>
    NUMERIC_TYPES.has(c.logicalType),
  )

  const groupable = source.columns.find((c) =>
    GROUPABLE_TYPES.has(c.logicalType),
  )

  if (numerics.length === 0 || !groupable) return null
  const valueField = numerics[0].id

  const timeField =
    numerics.find((c) => c.id !== valueField)?.id ?? numerics[0].id

  return {
    configVersion: COMPARATIVE_VIEW_CONFIG_VERSION,
    datasetId: source.datasetId,
    versionId: source.versionId ?? null,
    viewType: 'time_series',
    timeField,
    valueField,
    groupBy: [groupable.id],
    facetBy: null,
  }
}

export const COMPARATIVE_MATCH_MODES = ['row_key', 'position', 'field'] as const

export type ComparativeMatchMode = (typeof COMPARATIVE_MATCH_MODES)[number]

export const COMPARATIVE_MATCH_MODE_LABELS: Record<
  ComparativeMatchMode,
  string
> = {
  row_key: 'Dataset row key',
  position: 'Row position',
  field: 'Field value',
}

export const COMPARATIVE_MATCH_MISSING_LABEL = '(no key)'

export interface ComparativeSides {
  a: string | null
  b: string | null
}

export type ComparativePresence = 'both' | 'a-only' | 'b-only'

export interface ComparativePairedRow {
  key: string
  label: string
  aValue: number | null
  bValue: number | null

  delta: number | null
  presence: ComparativePresence
}

export interface ComparativePairing {
  rows: ComparativePairedRow[]
  matchedCount: number
  onlyACount: number
  onlyBCount: number

  changedCount: number

  rule: string
}

export function swapComparativeSides(
  sides: ComparativeSides,
): ComparativeSides {
  return { a: sides.b, b: sides.a }
}

export function describeComparativeMatchRule(
  matchBy: ComparativeMatchMode,
  fieldLabel?: string | null,
): string {
  switch (matchBy) {
    case 'position':
      return 'Rows are matched by their position in the run order within each side. Use this only when both sides hold the same rows in the same order.'
    case 'field':
      return `Rows are matched by the value of ${fieldLabel ?? 'the selected field'} on each row. A value present on one side only is listed as unmatched.`
    case 'row_key':
    default:
      return 'Rows are matched by the dataset row key recorded with each row — the same row identity the frozen source pins. A row present on one side only is listed as unmatched.'
  }
}

function pairingKey(
  row: DatasetRowInput,
  matchBy: ComparativeMatchMode,
  fieldId: string | null,
  position: number,
): string | null {
  if (matchBy === 'position') return String(position)

  if (matchBy === 'field') {
    if (!fieldId) return null
    const value = row[fieldId]

    // oxlint-disable-next-line typescript/no-base-to-string -- A field match key has always been the cell's native string form; JSON encoding would stop pairing rows that pair today.
    return value === null || value === undefined ? null : String(value)
  }

  const key = row[CHART_ROW_ID_KEY]
  const parsed = z.string().min(1).safeParse(key)

  return parsed.success ? parsed.data : null
}

export function pairComparativeSides(
  rows: DatasetRowInput[],
  config: ComparativeViewConfig,
  sides: ComparativeSides,
  matchBy: ComparativeMatchMode = 'row_key',
  fieldId: string | null = null,
  fieldLabel?: string | null,
): ComparativePairing {
  const rule = describeComparativeMatchRule(matchBy, fieldLabel)

  const empty: ComparativePairing = {
    rows: [],
    matchedCount: 0,
    onlyACount: 0,
    onlyBCount: 0,
    changedCount: 0,
    rule,
  }

  if (!sides.a || !sides.b) return empty

  const grouped = groupRowsByFields(rows, config.groupBy)
  const sideA = grouped.find((group) => group.key === sides.a)
  const sideB = grouped.find((group) => group.key === sides.b)

  if (!sideA || !sideB) return empty

  const collect = (group: GroupedRows) =>
    collectPairEntries(
      group.rowIndexes.map((rowIndex) => rows[rowIndex]),
      config.valueField,
      matchBy,
      fieldId,
    )

  const entriesA = collect(sideA)
  const entriesB = collect(sideB)

  return assemblePairing(entriesA, entriesB, rule)
}

type PairEntry = { label: string; value: number | null }

function collectPairEntries(
  rows: DatasetRowInput[],
  valueField: string,
  matchBy: ComparativeMatchMode,
  fieldId: string | null,
): Map<string, PairEntry> {
  const entries = new Map<string, PairEntry>()
  rows.forEach((row, offset) => {
    const key = pairingKey(row, matchBy, fieldId, offset + 1)

    const resolved = key ?? COMPARATIVE_MATCH_MISSING_LABEL

    const label =
      matchBy === 'position'
        ? `#${resolved}`
        : matchBy === 'field'
          ? `${resolved}`
          : resolved

    if (!entries.has(resolved)) {
      entries.set(resolved, {
        label,
        value: toComparableNumber(row[valueField]),
      })
    }
  })

  return entries
}

function assemblePairing(
  entriesA: Map<string, PairEntry>,
  entriesB: Map<string, PairEntry>,
  rule: string,
): ComparativePairing {
  const keys = [...new Set([...entriesA.keys(), ...entriesB.keys()])].sort(
    compareKeys,
  )

  const paired: ComparativePairedRow[] = keys.map((key) => {
    const a = entriesA.get(key)
    const b = entriesB.get(key)
    const aValue = a?.value ?? null
    const bValue = b?.value ?? null

    const presence: ComparativePresence =
      a && b ? 'both' : a ? 'a-only' : 'b-only'

    return {
      key,
      label: a?.label ?? b?.label ?? key,
      aValue,
      bValue,
      delta: aValue !== null && bValue !== null ? bValue - aValue : null,
      presence,
    }
  })

  return {
    rows: paired,
    matchedCount: paired.filter((row) => row.presence === 'both').length,
    onlyACount: paired.filter((row) => row.presence === 'a-only').length,
    onlyBCount: paired.filter((row) => row.presence === 'b-only').length,
    changedCount: paired.filter((row) => row.delta !== null && row.delta !== 0)
      .length,
    rule,
  }
}

export interface ComparativeSource {
  rows: DatasetRowInput[]

  valueField: string

  matchField: string | null
}

export function pairComparativeSources(
  a: ComparativeSource,
  b: ComparativeSource,
  matchBy: ComparativeMatchMode,
  matchFieldLabel?: string | null,
): ComparativePairing {
  const rule = describeComparativeMatchRule(matchBy, matchFieldLabel)

  return assemblePairing(
    collectPairEntries(a.rows, a.valueField, matchBy, a.matchField),
    collectPairEntries(b.rows, b.valueField, matchBy, b.matchField),
    rule,
  )
}
