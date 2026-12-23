import { z } from 'zod'

import type { DataClient } from '#/lib/data-client'
import {
  datasetFieldCategoryOptionSchema,
  listCanonicalDatasetSchemaVersionFields,
} from '#/lib/dataset-schema-definition-rpc'
import type { CanonicalDatasetSchemaField } from '#/lib/dataset-schema-definition-rpc'
import type {
  ImportColumnMapping,
  ImportTargetField,
} from '#/lib/import-mapping'

const categoryOptions = z.object({
  options: z.array(datasetFieldCategoryOptionSchema).optional(),
})

function targetField(field: CanonicalDatasetSchemaField): ImportTargetField {
  const category = categoryOptions.safeParse(field.category)

  return {
    id: field.field_id,
    key: field.key,
    label: field.label,
    logicalType: field.logical_type,
    nullable: field.nullable,
    unit: field.quantity?.storageUnit.trim() || null,
    options: (category.success ? (category.data.options ?? []) : [])
      .filter((option) => option.lifecycle === 'active')
      .map((option) => ({
        id: option.id,
        key: option.key,
        label: option.label,
      })),
    kind: 'dataset-field',
  }
}

/**
 * The fields an import writes to, read from the dataset's pinned schema on the server,
 * so a source import is checked against the real units, choices and links, whatever the
 * caller sent.
 */
export async function targetFieldsFor(
  client: DataClient,
  schemaVersionId: string,
): Promise<ImportTargetField[]> {
  const fields = await listCanonicalDatasetSchemaVersionFields(
    client,
    schemaVersionId,
  )

  return fields.filter((field) => field.lifecycle === 'active').map(targetField)
}

/** Points each mapped column at the server's copy of its field. */
export function withServerFields(
  mappings: ImportColumnMapping[] | undefined,
  fields: ImportTargetField[],
): ImportColumnMapping[] | undefined {
  if (!mappings) return undefined

  const byId = new Map(fields.map((field) => [field.id, field]))

  return mappings.map((mapping) => {
    if (mapping.kind !== 'field') return mapping

    const field = byId.get(mapping.field.id)

    return field
      ? { ...mapping, field }
      : { source: mapping.source, kind: 'ignore' }
  })
}
