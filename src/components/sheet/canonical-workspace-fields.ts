import { t } from '#/copy'
import type { FieldDefinition } from '#/lib/field-definition'
import type { CanonicalSheetGridColumn } from '#/lib/canonical-sheet-grid'
import type { SheetInstance } from '#/lib/sheet-instance-data'
import { z } from 'zod'
import { formatRecordReferenceLabel } from '#/lib/record-reference-cell'
import type {
  SheetbaseGridCellValue,
  SheetbaseGridColumn,
} from './sheetbase-grid'
import { categoryCellDisplayText } from '#/lib/canonical-sheet-grid'
import { selectableFieldOptions } from '#/lib/field-presentation'
import { formatMagnitude } from '#/lib/format-numbers'
import { displayTimeOrDuration, formatDuration } from '#/lib/time-duration'
import { personName } from '#/lib/well-person'
import type { SheetPromoteLocalField } from './sheet-promote'

export function recordCellDisplayText(
  labels: Record<string, { identifier: string; title: string } | undefined>,
  value: SheetbaseGridCellValue,
): string {
  const recordId = z.string().safeParse(value)

  if (!recordId.success) return ''
  const snapshot = labels[recordId.data]

  return snapshot ? formatRecordReferenceLabel(snapshot) : recordId.data
}

export function canonicalWorkspaceGridColumn(
  column: CanonicalSheetGridColumn,
  canWrite: boolean,
  labels: () => Record<
    string,
    { identifier: string; title: string } | undefined
  >,

  details = true,

  people?: ReadonlyMap<string, string>,

  peopleChoices?: readonly string[],
): SheetbaseGridColumn {
  const kind = column.presentation.kind
  const unit = column.field?.quantity?.storageUnit

  const base: Omit<SheetbaseGridColumn, 'type'> = {
    id: column.id,
    label: column.label,
    source: column.origin === 'calculation' ? 'calculated' : column.origin,
    readOnly: !canWrite || !column.editable,
    group: details ? ownerBand(column) : undefined,
    groupDescription: details ? ownerBandNote(column) : undefined,
    sourceLabel: details ? column.sourceLabel : undefined,
    showSource: details || column.origin === 'calculation',
  }

  if (kind === 'checkbox') return { ...base, type: 'checkbox' }

  if (kind === 'number' && unit)
    return {
      ...base,
      type: 'number',
      displayText: (value) => withUnit(value, unit),

      editText: (stored) => stored,
    }

  if (kind === 'number')
    return {
      ...base,
      type: 'number',
      displayText: (value) => {
        const magnitude = z.union([z.string(), z.number()]).safeParse(value)

        return magnitude.success ? formatMagnitude(magnitude.data) : undefined
      },
    }

  if (kind === 'date') return { ...base, type: 'date' }

  if (kind === 'time')
    return {
      ...base,
      type: 'text',
      displayText: (value) =>
        value === null || value === ''
          ? undefined
          : displayTimeOrDuration('time', value),
    }

  if (kind === 'duration')
    return {
      ...base,
      type: 'text',
      displayText: (value) => {
        const seconds = z.coerce.number().safeParse(value)

        return value === null || value === '' || !seconds.success
          ? undefined
          : formatDuration(seconds.data)
      },
      editText: (stored) => {
        const seconds = z.coerce.number().safeParse(stored)

        return seconds.success ? formatDuration(seconds.data) : stored
      },
    }

  if (kind === 'datetime-local') return { ...base, type: 'datetime' }

  if (kind === 'person-picker')
    return {
      ...base,
      type: 'select',
      options: [...(peopleChoices ?? people?.values() ?? [])].sort((a, b) =>
        a.localeCompare(b),
      ),
      displayText: (value) => {
        const userId = z.string().safeParse(value)

        return userId.success && userId.data !== ''
          ? personName(userId.data, people)
          : undefined
      },
    }

  if (kind === 'record-picker' && canWrite) {
    return {
      ...base,
      type: 'record',
      displayText: (value) => recordCellDisplayText(labels(), value),
    }
  }

  if (kind === 'record-picker') {
    return {
      ...base,
      type: 'text',
      displayText: (value) => recordCellDisplayText(labels(), value),
    }
  }

  if (kind === 'category-select' && column.field) {
    const options = selectableFieldOptions(column.field, null).map(
      (option) => option.label,
    )

    if (options.length > 0) {
      return {
        ...base,
        type: 'select',
        options,
        displayText: (value) => categoryCellDisplayText(column.field, value),
      }
    }
  }

  return { ...base, type: 'text' }
}

function ownerBand(column: CanonicalSheetGridColumn): string {
  if (column.origin === 'bound') return column.sourceLabel ?? column.group

  return column.group
}

function ownerBandNote(column: CanonicalSheetGridColumn): string {
  if (column.origin === 'calculation')
    return t('notebook.sheetEditLine.bandDerived')

  return column.origin === 'local'
    ? t('notebook.sheetEditLine.bandLocal')
    : t('notebook.sheetEditLine.bandBound')
}

function withUnit(
  value: SheetbaseGridCellValue,
  unit: string,
): string | undefined {
  const number = z.number().safeParse(value)
  const stored = z.string().safeParse(value)

  if (!number.success && !stored.success) return undefined

  if (stored.success && stored.data === '') return undefined

  const numeric = number.success ? number.data : Number(stored.data)

  if (!Number.isFinite(numeric)) return undefined
  const text = formatMagnitude(numeric) ?? String(numeric)

  return `${text} ${unit}`
}

export function recordPickerTargetModelKey(
  field: FieldDefinition | null,
): string | null {
  const target = field?.relationship?.target

  return target?.kind === 'model' ? target.modelKey : null
}

export function promotableLocalField(
  instance: SheetInstance,
  column: CanonicalSheetGridColumn | undefined,
): SheetPromoteLocalField | null {
  if (!column || column.origin !== 'local' || !column.field) return null

  const field = instance.state.localFields.find(
    (item) => item.fieldId === column.id && item.lifecycle === 'active',
  )

  if (!field) return null

  const quantity: SheetPromoteLocalField['quantity'] = field.quantity
    ? { storageUnit: field.quantity.storageUnit }
    : null

  if (quantity && field.quantity?.preferredDisplayUnit !== undefined) {
    quantity.preferredDisplayUnit = field.quantity.preferredDisplayUnit
  }

  return {
    fieldId: field.fieldId,
    key: field.key,
    label: field.label,
    logicalType: field.logicalType,
    quantity,
  }
}
