import { recordFieldValue } from '#/components/models/models-data'
import type { RecordModelRecord } from '#/components/models/models-data'
import type { ModelFieldDefinition } from '#/lib/model-fields'

export type PluginRowValue = Exclude<
  ReturnType<typeof recordFieldValue>,
  undefined
>

export interface PluginRow {
  id: string
  identifier: string
  title: string
  status: string
  [fieldName: string]: PluginRowValue
}

export function pluginRow(
  record: RecordModelRecord,
  fields: readonly ModelFieldDefinition[],
  inputs?: readonly string[],
): PluginRow {
  const row: PluginRow = {
    id: record.id,
    identifier: record.identifier,
    title: record.title,
    status: record.status,
  }

  const wanted = inputs ? new Set(inputs) : null

  for (const field of fields) {
    if (wanted && !wanted.has(field.fieldName)) continue

    row[field.fieldName] = recordFieldValue(record, field.fieldName) ?? null
  }

  return row
}
