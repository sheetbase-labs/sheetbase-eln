import { parseSheetDefinitionConfiguration } from './sheet-definition'
import type { SheetDefinitionConfiguration } from './sheet-definition'
import type { FieldValidation } from './field-definition'
import { recategorise } from './term-lists'
import type { ColumnCategory, SharedTermList } from './term-lists'

export const ADDABLE_COLUMN_TYPES = [
  'text',
  'integer',
  'decimal',
  'boolean',
  'date',
  'timestamp',
  'time',
  'duration',
  'well',
  'person',
  'category',
] as const

export type AddableColumnType = (typeof ADDABLE_COLUMN_TYPES)[number]

export interface NewSheetColumn {
  label: string
  type: AddableColumnType

  unit?: string
  required: boolean

  min?: number
  max?: number

  /** The choices of a `category` column, from a shared list. */
  category?: ColumnCategory
}

export function columnKeyFor(
  label: string,
  taken: ReadonlySet<string>,
): string {
  const words = label
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 50)

  const base = /^[a-z]/.test(words)
    ? words
    : `column_${words}`.replace(/_$/, '')

  let key = base
  let count = 2

  while (taken.has(key)) {
    key = `${base}_${count}`
    count += 1
  }

  return key
}

const NUMERIC: readonly AddableColumnType[] = ['integer', 'decimal']

export function addSheetColumn(
  configuration: SheetDefinitionConfiguration,
  column: NewSheetColumn,
  newId: () => string = () => crypto.randomUUID(),
): SheetDefinitionConfiguration {
  const label = column.label.trim()

  if (!label) throw new Error('A column needs a name.')

  if (
    configuration.columns.some(
      (existing) =>
        existing.field.label.trim().toLowerCase() === label.toLowerCase(),
    )
  )
    throw new Error('A column with that name is already in the sheet.')

  if (column.type === 'category' && !column.category)
    throw new Error('A choice column needs a shared list.')

  const numeric = NUMERIC.includes(column.type)
  const unit = numeric ? column.unit?.trim() : undefined
  const id = newId()

  const validation: FieldValidation = {}

  if (numeric && column.min !== undefined) validation.min = column.min

  if (numeric && column.max !== undefined) validation.max = column.max

  const key = columnKeyFor(
    label,
    new Set(configuration.columns.map((existing) => existing.field.key)),
  )

  return parseSheetDefinitionConfiguration({
    ...configuration,
    columns: [
      ...configuration.columns,
      {
        id,
        field: {
          key,
          label,
          fieldId: id,
          category: column.type === 'category' ? column.category : null,
          nullable: !column.required,
          quantity: unit
            ? { kind: 'measurement', dimension: unit, storageUnit: unit }
            : null,
          lifecycle: 'active',
          validation,
          cardinality: 'one',
          computation: { mode: 'stored' },
          description: null,
          logicalType: column.type,
          defaultValue: null,
          relationship: null,
        },
        source: { kind: 'declared' },
      },
    ],
    presentation: {
      ...configuration.presentation,
      columnOrder: [...configuration.presentation.columnOrder, id],
    },
  })
}

/**
 * Point a choice column at another shared list, or back to its own choices.
 * Choices the column had that the list lacks stay as retired ones.
 */
export function setSheetColumnList(
  configuration: SheetDefinitionConfiguration,
  column: string,
  list: SharedTermList | null,
): SheetDefinitionConfiguration {
  const wanted = column.trim().toLowerCase()

  const target = configuration.columns.find(
    (existing) =>
      existing.id === column ||
      existing.field.key === wanted ||
      existing.field.label.trim().toLowerCase() === wanted,
  )

  if (!target) throw new Error('No column with that name is in the sheet.')

  if (target.field.logicalType !== 'category' || !target.field.category)
    throw new Error('That column is not a choice column.')

  if (target.field.category.kind !== 'embedded')
    throw new Error('That column takes its choices another way.')

  const category = recategorise(target.field.category, list)

  return parseSheetDefinitionConfiguration({
    ...configuration,
    columns: configuration.columns.map((existing) =>
      existing.id === target.id
        ? { ...existing, field: { ...existing.field, category } }
        : existing,
    ),
  })
}
