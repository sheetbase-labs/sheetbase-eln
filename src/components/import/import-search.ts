import { safeReturnTo } from '#/lib/create-context-search'
import { z } from 'zod'

export interface ImportSearch {
  step?: 'map' | 'check'
  dataset?: string
  experiment?: string
  instrument?: string
  parser?: string
  map?: string
  sheet?: string
  units?: string

  project?: string

  returnTo?: string
}

const optionalText = z.string().min(1).optional().catch(undefined)

const searchSchema = z.object({
  step: z.enum(['map', 'check']).optional().catch(undefined),
  dataset: optionalText,
  experiment: optionalText,
  instrument: optionalText,
  parser: optionalText,
  map: optionalText,
  sheet: optionalText,
  units: optionalText,
  project: optionalText,
  returnTo: z.unknown().transform(safeReturnTo).optional(),
})

export const parseImportSearch = searchSchema.parse.bind(searchSchema)

export function serializeImportMapping(
  values: Record<string, string>,
  keepEmpty = false,
): string {
  return Object.entries(values)
    .filter(([, fieldId]) => keepEmpty || Boolean(fieldId))
    .map(
      ([source, fieldId]) =>
        `${encodeURIComponent(source)}:${encodeURIComponent(fieldId)}`,
    )
    .join(',')
}

export function parseImportMapping(value: string | undefined) {
  if (!value) return {}
  const values: Record<string, string> = {}

  for (const pair of value.split(',')) {
    const separator = pair.indexOf(':')

    if (separator <= 0) continue

    try {
      const source = decodeURIComponent(pair.slice(0, separator))
      const fieldId = decodeURIComponent(pair.slice(separator + 1))

      if (source) values[source] = fieldId
    } catch {
      // A malformed pair is ignored rather than failing the whole link.
    }
  }

  return values
}
