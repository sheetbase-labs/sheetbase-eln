import type { DataClient } from './data-client'
import { commitDatasetRowBatch, createDataset } from './dataset-product'
import type { DatasetCommitRow, DatasetRowValues } from './dataset-product'
import { createStructureFromFile } from './import/data'
import type { StructureFieldInput } from './import/data'
import { columnKeyFromName, INFERRED_TYPES } from './import-infer'
import type { InferredType } from './import-infer'
import {
  numberFieldIds,
  numberFromText,
  numericTextFieldIds,
} from './chart-sheet-source'
import {
  limitColumnLabel,
  parseCensored,
  splitForColumns,
} from './censored-value'
import type { SheetInstance } from './sheet-instance-data'

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function inferredType(logicalType: string): InferredType {
  const known = INFERRED_TYPES.find((type) => type === logicalType)

  return known ?? 'text'
}

/** The sheet's own columns as dataset fields, keeping the same field ids. */
export function sheetDatasetFields(
  instance: SheetInstance,
): StructureFieldInput[] {
  const taken = new Set<string>()
  const numeric = numericTextFieldIds(instance)

  const limited = limitedFieldIds(instance)

  return instance.state.localFields.flatMap((field) => {
    const key = columnKeyFromName(field.label, taken)
    taken.add(key)

    const own: StructureFieldInput = {
      fieldId: field.fieldId,
      key,
      label: field.label,
      logicalType: numeric.has(field.fieldId)
        ? 'decimal'
        : inferredType(field.logicalType),
      unit: null,
    }

    if (!limited.has(field.fieldId)) return [own]
    const label = limitColumnLabel(field.label)
    const companionKey = columnKeyFromName(label, taken)
    taken.add(companionKey)

    return [
      own,
      {
        fieldId: limitFieldId(field.fieldId),
        key: companionKey,
        label,
        logicalType: 'text',
        unit: null,
      },
    ]
  })
}

/** The id of the text column that carries the sign for a number column. */
function limitFieldId(fieldId: string): string {
  const tail = fieldId.slice(-4)

  const bump = ((Number.parseInt(tail, 16) + 1) % 0x10000)
    .toString(16)
    .padStart(4, '0')

  return `${fieldId.slice(0, -4)}${bump}`
}

/** Number columns that hold at least one result at a limit. */
function limitedFieldIds(instance: SheetInstance): Set<string> {
  const numeric = numberFieldIds(instance)
  const found = new Set<string>()

  for (const cells of Object.values(instance.state.localValues))
    for (const [fieldId, value] of Object.entries(cells)) {
      const cell = Array.isArray(value) ? (value.at(0) ?? null) : value

      if (numeric.has(fieldId) && parseCensored(cell) !== null)
        found.add(fieldId)
    }

  return found
}

/** One dataset row per sheet row; cells of a column the type can't hold stay as text. */
export function sheetDatasetRows(
  instance: SheetInstance,
  fields: readonly StructureFieldInput[],
): DatasetCommitRow[] {
  const types = new Map(fields.map((f) => [f.fieldId, f.logicalType]))
  const limited = limitedFieldIds(instance)

  return Object.entries(instance.state.localValues).map(([rowKey, cells]) => {
    const values: DatasetRowValues = {}

    for (const [fieldId, value] of Object.entries(cells)) {
      const type = types.get(fieldId)

      if (type === undefined || value === null) continue

      if (limited.has(fieldId)) {
        const { value: number, qualifier } = splitForColumns(
          String(Array.isArray(value) ? value.at(0) : value),
        )

        const parsed = Number(number)

        if (number !== '' && Number.isFinite(parsed)) values[fieldId] = parsed

        if (qualifier !== '') values[limitFieldId(fieldId)] = qualifier
        continue
      }

      values[fieldId] =
        type === 'text'
          ? String(value)
          : type === 'decimal'
            ? (numberFromText(value) ?? value)
            : value
    }

    return {
      operation: 'create',
      rowId: UUID.test(rowKey) ? rowKey : crypto.randomUUID(),
      values,
    }
  })
}

export async function saveSheetAsDataset(
  client: DataClient,
  input: {
    instance: SheetInstance
    name: string
    createdByUserId?: string | null
  },
): Promise<{ datasetId: string; rowCount: number }> {
  const { instance } = input
  const name = input.name.trim() || instance.name
  const fields = sheetDatasetFields(instance)

  if (fields.length === 0) throw new Error('This sheet has no columns yet.')

  const structure = await createStructureFromFile(client, {
    workspaceId: instance.workspaceId,
    name,
    fields,
  })

  const dataset = await createDataset(client, {
    workspaceId: instance.workspaceId,
    schemaVersionId: structure.schemaVersionId,
    name,
    primaryProjectId: instance.projectId,
    createdByUserId: input.createdByUserId ?? null,
  })

  const rows = sheetDatasetRows(instance, fields)

  if (rows.length > 0)
    await commitDatasetRowBatch(client, {
      datasetId: dataset.id,
      expectedRevision: dataset.revision,
      idempotencyKey: `sheet-to-dataset:${instance.id}:${dataset.id}`,
      rows,
    })

  return { datasetId: dataset.id, rowCount: rows.length }
}
