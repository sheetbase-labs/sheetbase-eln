import { INFERRED_TYPES, inferColumnType } from '#/lib/import-infer'
import type { InferredType } from '#/lib/import-infer'
import type { ResultPreview } from './result-preview'

export interface ResultField {
  key: string
  label: string
  type: InferredType
}

/** "lactate_per_glucose" as people read it: "Lactate per glucose". */
function labelOf(key: string): string {
  const words = key.replaceAll('_', ' ').trim()

  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * The columns a new dataset needs to hold a result. A column that comes
 * straight from a dataset keeps that dataset's type and label; the rest are
 * read from the rows on show, and whole numbers count as decimals because a
 * later run can bring a fraction.
 */
export function resultFields(
  result: ResultPreview,
  sources: ReadonlyArray<{ key: string; label: string; type: string }>,
): ResultField[] {
  const known = new Map(sources.map((field) => [field.key, field]))

  return result.columns.map((key, index) => {
    const values = result.rows.flatMap((row) => {
      const value = row[index]

      return value === null || value === '' ? [] : [String(value)]
    })

    const seen = inferColumnType(values, key)
    const from = known.get(key)

    return {
      key,
      label: from?.label ?? labelOf(key),
      type: storable(from?.type) ?? (seen === 'integer' ? 'decimal' : seen),
    }
  })
}

function storable(type: string | undefined): InferredType | undefined {
  return INFERRED_TYPES.find((candidate) => candidate === type)
}
