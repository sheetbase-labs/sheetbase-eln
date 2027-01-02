import { z } from 'zod'
import { parseCensored } from './censored-value'
import {
  enteredNumberText,
  isLimitedResult,
  numberForChecks,
} from './entered-number'

import { wellFromText } from './well-person'
import { composedSheetGridMatrix } from './composed-sheet-grid'
import type { ComposedSheetGridColumn } from './composed-sheet-grid'
import type {
  ComposedSheetCellValue,
  ComposedSheetRow,
  ComposedSheetSnapshot,
} from './sheet-composition-data'
import { fieldEditorPresentation } from './field-presentation'
import type { FieldEditorPresentation } from './field-presentation'
import type { FieldDefinition, FieldOption } from './field-definition'
import {
  parseQuantityNumericValue,
  validateFieldValue,
} from './field-value-validation'
import type { SheetDefinitionConfiguration } from './sheet-definition'
import type { SheetInstance } from './sheet-instance-data'
import { sheetLocalScalarSchema, sheetLocalValueSchema } from './sheet-instance'
import type { SheetLocalValue, SheetPresentation } from './sheet-instance'
import { sheetLocalValueError } from './sheet-local-data'
import type { SheetInstanceCalculationResult } from './sheet-local-data'
import { coerceTimeOrDurationInput } from './time-duration'

export type CanonicalSheetColumnOrigin = 'bound' | 'local' | 'calculation'

export const SHEET_LOCAL_GROUP = 'This experiment'

export const SHEET_DERIVED_GROUP = 'Derived'

const SHEET_BOUND_GROUP_FALLBACK = 'Dataset'

export interface CanonicalSheetGridColumn {
  id: string
  label: string
  origin: CanonicalSheetColumnOrigin
  field: FieldDefinition | null
  presentation: FieldEditorPresentation
  editable: boolean

  group: string

  sourceLabel?: string
}

export type CanonicalSheetCellValue =
  | ComposedSheetCellValue
  | SheetLocalValue
  | SheetInstanceCalculationResult['calculatedValue']

export interface CanonicalSheetGridMatrix {
  columns: CanonicalSheetGridColumn[]
  rowKeys: string[]
  rowKinds: Array<'local' | 'composed'>
  data: CanonicalSheetCellValue[][]
}

function activeLocalFields(instance: SheetInstance) {
  return instance.state.localFields.filter(
    (field) => field.lifecycle === 'active',
  )
}

function localColumn(field: FieldDefinition): CanonicalSheetGridColumn {
  const calculation = field.computation.mode === 'computed'

  return {
    id: field.fieldId,
    label: field.label,
    origin: calculation ? 'calculation' : 'local',
    field,
    presentation: fieldEditorPresentation(field.logicalType, {
      relationshipTarget: field.relationship?.target.kind ?? null,
    }),
    editable: !calculation,
    group: calculation ? SHEET_DERIVED_GROUP : SHEET_LOCAL_GROUP,
  }
}

function boundColumn(
  column: ComposedSheetGridColumn,
  field: FieldDefinition | null,
  source: { group: string; sourceLabel?: string },
): CanonicalSheetGridColumn {
  return {
    id: column.id,
    label: column.label,
    origin: 'bound',
    field,
    presentation: column.presentation,
    editable: column.editable,
    group: source.group,
    sourceLabel: source.sourceLabel,
  }
}

function bindingSourceName(
  configuration: SheetDefinitionConfiguration | undefined,
  bindingId: string,
): string | undefined {
  if (!configuration) return undefined
  const binding = configuration.bindings.find((item) => item.id === bindingId)

  if (!binding) return undefined

  const parameter = configuration.parameters.find(
    (item) => item.id === binding.parameterId,
  )

  return parameter?.label ?? binding.key
}

function bindingSnapshotRevision(
  rows: readonly ComposedSheetRow[],
  bindingId: string,
): number | undefined {
  for (const row of rows) {
    for (const source of row.sources) {
      if (source.bindingId === bindingId && source.sourceKind === 'dataset')
        return source.datasetRevision
    }
  }

  return undefined
}

const timestampInput =
  /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/

function canonicalTimestampInput(raw: string): string | null {
  const match = timestampInput.exec(raw)

  if (!match) return null
  const [, date, time, seconds = '00', fraction = ''] = match
  const offset = match.at(5) ?? 'Z'

  return `${date}T${time}:${seconds}${fraction}${offset}`
}

function canonicalCategoryOption(
  field: FieldDefinition,
  raw: string,
): FieldOption | undefined {
  if (field.category?.kind !== 'embedded') return undefined
  const options = field.category.options

  return (
    options.find((option) => option.id === raw) ??
    options.find(
      (option) => option.key === raw && option.lifecycle === 'active',
    ) ??
    options.find(
      (option) => option.label === raw && option.lifecycle === 'active',
    )
  )
}

// What people type or paste from Excel for a yes or no value.
const YES = new Set(['true', 'yes', 'y', '1'])
const NO = new Set(['false', 'no', 'n', '0'])

export function parseSheetStoredCell<Input>(
  field: FieldDefinition | null,
  stored: Input,
): Input | SheetLocalValue {
  const seconds = z
    .string()
    .regex(/^\d+(?:\.\d+)?$/)
    .safeParse(stored)

  if (field?.logicalType === 'duration' && seconds.success)
    return Number(seconds.data)

  return parseSheetCellInput(field, stored)
}

export function parseSheetCellInput<Input>(
  field: FieldDefinition | null,
  raw: Input,
): Input | SheetLocalValue {
  if (raw === '' || raw === undefined) return null

  if (!field) return raw

  if (field.logicalType === 'boolean') {
    const boolean = z.boolean().safeParse(raw)

    if (boolean.success) return boolean.data

    const typed = String(raw).trim().toLowerCase()

    if (YES.has(typed)) return true

    if (NO.has(typed)) return false

    return raw
  }

  if (field.logicalType === 'decimal') {
    // A number is kept as it was typed when its plain form would lose zeros.
    const kept = enteredNumberText(raw)

    if (kept !== null) return kept
  }

  if (field.logicalType === 'integer' || field.logicalType === 'decimal') {
    // A result at a limit ('<0.5', '<LOD') is kept as typed.
    const limited = parseCensored(z.string().safeParse(raw).data)

    if (limited) return limited.text

    const parsed = z.number().safeParse(parseQuantityNumericValue(field, raw))

    if (parsed.success) return parsed.data

    return raw
  }

  if (field.logicalType === 'time' || field.logicalType === 'duration')
    return coerceTimeOrDurationInput(field.logicalType, raw)

  const text = z.string().safeParse(raw)

  if (field.logicalType === 'well' && text.success)
    return wellFromText(text.data)

  if (field.logicalType === 'timestamp' && text.success) {
    const coerced = canonicalTimestampInput(text.data)

    if (coerced) return coerced

    return raw
  }

  if (field.logicalType === 'category' && text.success) {
    const option = canonicalCategoryOption(field, text.data)

    if (option) return option.id

    return raw
  }

  return raw
}

export function canonicalSheetGridMatrix(input: {
  instance: SheetInstance
  composition: ComposedSheetSnapshot | null
  calculationResults?: Record<
    string,
    Record<string, SheetInstanceCalculationResult['calculatedValue']>
  >
}): CanonicalSheetGridMatrix {
  const localFields = activeLocalFields(input.instance)
  const calculations = input.instance.state.instanceCalculations ?? []

  const calculationColumns = calculations
    .filter((item) => item.lifecycle === 'active')
    .map((item) => localColumn(item.outputField))

  if (input.composition) {
    const composed = composedSheetGridMatrix(input.composition)

    const definitionFields = new Map(
      (input.composition.definitionConfiguration?.columns ?? []).map(
        (item) => [item.id, item.field] as const,
      ),
    )

    const configuration = input.composition.definitionConfiguration
    const definitionBindings = new Map<string, string>()

    for (const item of configuration?.columns ?? []) {
      if (item.source.kind === 'bound')
        definitionBindings.set(item.id, item.source.bindingId)
    }

    const boundSource = (columnId: string) => {
      const bindingId = definitionBindings.get(columnId)

      if (!bindingId) return { group: SHEET_BOUND_GROUP_FALLBACK }
      const name = bindingSourceName(configuration, bindingId)

      const revision = bindingSnapshotRevision(
        input.composition!.rows,
        bindingId,
      )

      const group = name ?? SHEET_BOUND_GROUP_FALLBACK

      return {
        group,
        sourceLabel:
          revision === undefined ? name : `${group} · rev ${revision}`,
      }
    }

    const bound = composed.columns.map((column) =>
      boundColumn(
        column,
        definitionFields.get(column.id) ?? null,
        boundSource(column.id),
      ),
    )

    const boundIds = new Set(bound.map((column) => column.id))

    const definitionOwn = (
      input.composition.identity.kind === 'local'
        ? (configuration?.columns ?? [])
        : []
    )
      .filter(
        (item) =>
          item.field.lifecycle === 'active' &&
          item.source.kind !== 'bound' &&
          !boundIds.has(item.id),
      )
      .map((item): CanonicalSheetGridColumn => {
        const column = localColumn({ ...item.field, fieldId: item.id })

        return {
          ...column,
          label: item.field.label,
          origin: item.source.kind === 'calculated' ? 'calculation' : 'local',
          editable: item.source.kind === 'declared' && column.editable,
          group:
            item.source.kind === 'calculated'
              ? SHEET_DERIVED_GROUP
              : SHEET_LOCAL_GROUP,
        }
      })

    const calculationOfColumn = new Map(
      (configuration?.columns ?? []).flatMap((item) =>
        item.source.kind === 'calculated'
          ? [[item.id, item.source.calculationId] as const]
          : [],
      ),
    )

    const ownIds = new Set(definitionOwn.map((column) => column.id))

    const extraLocal = localFields
      .filter(
        (field) => !boundIds.has(field.fieldId) && !ownIds.has(field.fieldId),
      )
      .map(localColumn)

    const extraCalc = calculationColumns.filter(
      (column) => !boundIds.has(column.id),
    )

    const columns = [...bound, ...definitionOwn, ...extraLocal, ...extraCalc]
    const composedKeys = new Set(composed.rowKeys)

    const unmatchedLocal = Object.keys(input.instance.state.localValues).filter(
      (rowKey) => !composedKeys.has(rowKey),
    )

    const rowKeys = [...composed.rowKeys, ...unmatchedLocal]

    const boundIndex = new Map(
      composed.columns.map((column, index) => [column.id, index]),
    )

    const boundSourceIndex = columns.map((column) =>
      column.origin === 'bound' ? (boundIndex.get(column.id) ?? -1) : -1,
    )

    const data = rowKeys.map((rowKey, index) => {
      const composedRow =
        index < composed.rowKeys.length ? composed.data[index] : null

      const localRow = Object.hasOwn(input.instance.state.localValues, rowKey)
        ? input.instance.state.localValues[rowKey]
        : undefined

      const calculatedRow = input.calculationResults?.[rowKey]

      return columns.map((column, columnIndex) => {
        if (column.origin === 'bound' && composedRow) {
          const sourceIndex = boundSourceIndex[columnIndex]

          return sourceIndex < 0 ? null : (composedRow[sourceIndex] ?? null)
        }

        if (column.origin === 'calculation') {
          const calculationId = calculationOfColumn.get(column.id)

          return (
            calculatedRow?.[calculationId ?? column.id] ??
            localRow?.[column.id] ??
            null
          )
        }

        return localRow?.[column.id] ?? null
      })
    })

    return {
      columns,
      rowKeys,
      rowKinds: rowKeys.map((rowKey) =>
        composedKeys.has(rowKey) ? 'composed' : 'local',
      ),
      data,
    }
  }

  const columns = [...localFields.map(localColumn), ...calculationColumns]
  const rowKeys = Object.keys(input.instance.state.localValues)

  return {
    columns,
    rowKeys,
    data: rowKeys.map((rowKey) => {
      const localRow = input.instance.state.localValues[rowKey]
      const calculatedRow = input.calculationResults?.[rowKey]

      return columns.map((column) => {
        if (column.origin === 'calculation') {
          return calculatedRow?.[column.id] ?? localRow[column.id] ?? null
        }

        return localRow[column.id] ?? null
      })
    }),
    rowKinds: rowKeys.map(() => 'local'),
  }
}

export function sheetWriteError<Input>(
  column: Pick<CanonicalSheetGridColumn, 'field'>,
  value: Input,
): string | null {
  const error = validateCanonicalCell(column.field, value)

  return error === 'numeric_validation' ? null : error
}

export function validateCanonicalCell<Input>(
  field: FieldDefinition | null,
  value: Input,
): string | null {
  if (field && !isLimitedResult(field.logicalType, value)) {
    const error = validateFieldValue(
      field,
      numberForChecks(field.logicalType, value),
    )

    if (error) return error
  }

  const parsed = sheetLocalValueSchema.safeParse(value)

  if (!parsed.success) return 'invalid_value'

  return field ? sheetLocalValueError(field, parsed.data) : null
}

export function applySheetPresentation(
  matrix: CanonicalSheetGridMatrix,
  presentation: SheetPresentation,
): CanonicalSheetGridMatrix {
  const byId = new Map(matrix.columns.map((column) => [column.id, column]))

  const hidden = new Set(
    presentation.hiddenColumnIds.filter((id) => byId.has(id)),
  )

  const ordered: CanonicalSheetGridColumn[] = []
  const seen = new Set<string>()

  for (const id of presentation.columnOrder) {
    if (hidden.has(id) || seen.has(id)) continue
    const column = byId.get(id)

    if (!column) continue
    seen.add(id)
    ordered.push(column)
  }

  for (const column of matrix.columns) {
    if (hidden.has(column.id) || seen.has(column.id)) continue
    seen.add(column.id)
    ordered.push(column)
  }

  const sourceIndexById = new Map(
    matrix.columns.map((column, index) => [column.id, index]),
  )

  const orderIndex = ordered.map((column) => {
    const index = sourceIndexById.get(column.id)

    if (index === undefined) throw new Error('Missing canonical column index.')

    return index
  })

  const data = matrix.data.map((row) => orderIndex.map((index) => row[index]))

  return {
    columns: ordered,
    rowKeys: matrix.rowKeys,
    rowKinds: matrix.rowKinds,
    data,
  }
}

export type BulkChangeRejection =
  | { kind: 'read_only_column'; label: string }
  | { kind: 'invalid_value'; label: string; detail: string }

export interface CanonicalCellChangeResult {
  changes: Array<[number, string | number, unknown, unknown]>
  rejection: BulkChangeRejection | null
}

export function resolveCanonicalCellChanges(
  columns: CanonicalSheetGridColumn[],
  changes: Array<[number, string | number, unknown, unknown]>,
): CanonicalCellChangeResult {
  const resolved: Array<[number, string | number, unknown, unknown]> = []

  for (const change of changes) {
    const columnIndex = Number(change[1])

    const column = columns.at(columnIndex)

    if (!column) {
      resolved.push([change[0], change[1], change[2], change[3]])
      continue
    }

    if (!column.editable) {
      return {
        changes: resolved,
        rejection: { kind: 'read_only_column', label: column.label },
      }
    }

    const value = parseSheetCellInput(column.field, change[3])
    const invalid = sheetWriteError(column, value)

    if (invalid) {
      return {
        changes: resolved,
        rejection: {
          kind: 'invalid_value',
          label: column.label,
          detail: invalid,
        },
      }
    }

    resolved.push([change[0], change[1], change[2], value])
  }

  return { changes: resolved, rejection: null }
}

export function firstBulkChangeRejection(
  columns: CanonicalSheetGridColumn[],
  changes: Array<[number, string | number, unknown, unknown]>,
): BulkChangeRejection | null {
  return resolveCanonicalCellChanges(columns, changes).rejection
}

export function clearContentsUpdates<Input>(
  columns: CanonicalSheetGridColumn[],
  ranges: Array<{
    from: { row: number | null; col: number | null }
    to: { row: number | null; col: number | null }
  }>,
  readCell: (row: number, col: number) => Input,
  toPhysicalColumn: (visualColumn: number) => number = (col) => col,
): Array<[number, number, null]> {
  const updates: Array<[number, number, null]> = []

  for (const range of ranges) {
    const fromRow = range.from.row ?? 0
    const toRow = range.to.row ?? 0
    const fromCol = range.from.col ?? 0
    const toCol = range.to.col ?? 0
    const startRow = Math.max(0, Math.min(fromRow, toRow))
    const endRow = Math.max(fromRow, toRow)
    const startCol = Math.max(0, Math.min(fromCol, toCol))
    const endCol = Math.max(fromCol, toCol)

    for (let row = startRow; row <= endRow; row += 1) {
      for (let col = startCol; col <= endCol; col += 1) {
        const column = columns.at(toPhysicalColumn(col))

        if (!column || !column.editable) continue
        const current = readCell(row, col)

        if (current == null || current === '') continue
        updates.push([row, col, null])
      }
    }
  }

  return updates
}

export function canonicalSheetColumnHeader(
  column: CanonicalSheetGridColumn,
): string {
  const unit = column.field?.quantity?.storageUnit

  return unit ? `${column.label} (${unit})` : column.label
}

export function categoryCellDisplayText<Input>(
  field: FieldDefinition | null,
  value: Input,
): string {
  if (value == null) return ''

  if (field?.category?.kind === 'embedded') {
    const option =
      field.category.options.find((item) => item.id === value) ??
      field.category.options.find((item) => item.key === value)

    if (option) return option.label
  }

  return String(value)
}

export interface HotFilterConditionStack {
  column: number
  conditions: Array<{ name: string; args?: unknown[] }>
  operation?: string
}

export interface HotFilterAddition {
  column: number
  name: 'eq' | 'neq' | 'empty' | 'not_empty' | 'true' | 'false'
  args: unknown[]
}

const CAPTURED_FILTER_CAP = 32

function isFilterValue<Input>(
  value: Input,
): value is Input &
  Exclude<SheetPresentation['filters'][number]['value'], undefined> {
  return sheetLocalScalarSchema.safeParse(value).success
}

export function hotFiltersToPresentationFilters(
  conditionsStack: readonly HotFilterConditionStack[],
  columns: ReadonlyArray<{ id: string }>,
): SheetPresentation['filters'] {
  const filters: SheetPresentation['filters'] = []

  for (const entry of conditionsStack) {
    if (entry.operation !== undefined && entry.operation !== 'conjunction')
      continue

    if (
      !Number.isInteger(entry.column) ||
      entry.column < 0 ||
      entry.column >= columns.length
    )
      continue
    const columnId = columns[entry.column]?.id

    if (!columnId) continue

    for (const condition of entry.conditions) {
      if (filters.length >= CAPTURED_FILTER_CAP) return filters
      const name = condition.name

      if (name === 'true') {
        filters.push({ columnId, operator: 'equals', value: true })
        continue
      }

      if (name === 'false') {
        filters.push({ columnId, operator: 'equals', value: false })
        continue
      }

      if (name === 'empty') {
        filters.push({ columnId, operator: 'is-empty' })
        continue
      }

      if (name === 'not_empty') {
        filters.push({ columnId, operator: 'is-not-empty' })
        continue
      }

      if (name === 'eq' || name === 'neq') {
        const value = condition.args?.at(0)

        if (!isFilterValue(value)) continue
        filters.push({
          columnId,
          operator: name === 'eq' ? 'equals' : 'not-equals',
          value,
        })
      }
    }
  }

  return filters
}

export function presentationFiltersToHotAdditions(
  filters: SheetPresentation['filters'],
  columns: ReadonlyArray<{ id: string }>,
): HotFilterAddition[] {
  const additions: HotFilterAddition[] = []

  const visualByColumnId = new Map(
    columns.map((column, index) => [column.id, index]),
  )

  for (const filter of filters) {
    const column = visualByColumnId.get(filter.columnId)

    if (column === undefined) continue

    if (filter.operator === 'equals') {
      if (filter.value === true) {
        additions.push({ column, name: 'true', args: [] })
      } else if (filter.value === false) {
        additions.push({ column, name: 'false', args: [] })
      } else {
        additions.push({ column, name: 'eq', args: [filter.value ?? null] })
      }
    } else if (filter.operator === 'not-equals') {
      additions.push({ column, name: 'neq', args: [filter.value ?? null] })
    } else if (filter.operator === 'is-empty') {
      additions.push({ column, name: 'empty', args: [] })
    } else {
      additions.push({ column, name: 'not_empty', args: [] })
    }
  }

  return additions
}

export function filterAdditionsToDisplayColumns(
  additions: HotFilterAddition[],
  canonicalColumns: ReadonlyArray<{ id: string }>,
  displayColumns: ReadonlyArray<{ id: string }>,
): HotFilterAddition[] {
  const displayByColumnId = new Map(
    displayColumns.map((column, index) => [column.id, index]),
  )

  const projected: HotFilterAddition[] = []

  for (const addition of additions) {
    const columnId = canonicalColumns.at(addition.column)?.id

    if (!columnId) continue
    const display = displayByColumnId.get(columnId)

    if (display === undefined) continue
    projected.push({ ...addition, column: display })
  }

  return projected
}

export function preserveHiddenColumnFilters(
  captured: SheetPresentation['filters'],
  previous: SheetPresentation['filters'],
  canonicalColumns: ReadonlyArray<{ id: string }>,
  displayColumns: ReadonlyArray<{ id: string }>,
): SheetPresentation['filters'] {
  const displayIds = new Set(displayColumns.map((column) => column.id))
  const capturedIds = new Set(captured.map((filter) => filter.columnId))

  const canonicalIds = new Set(canonicalColumns.map((column) => column.id))

  const preserved = previous.filter(
    (filter) =>
      !displayIds.has(filter.columnId) &&
      !capturedIds.has(filter.columnId) &&
      canonicalIds.has(filter.columnId),
  )

  return [...preserved, ...captured].slice(0, CAPTURED_FILTER_CAP)
}
