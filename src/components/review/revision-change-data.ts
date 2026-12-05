import { z } from 'zod'

import type { RevisionChange } from '#/lib/revision-diff'
import { t } from '#/copy'

export const areaLabel = (area: RevisionChange['area']) =>
  t(`projects.diffReview.areas.${area}`)

const textValue = z.string()

const objectValue = z.custom<object>(
  (value) => Object(value) === value && !(value instanceof Function),
)

const scalarValue = z.union([
  z.number(),
  z.nan(),
  z.literal(Infinity),
  z.literal(-Infinity),
  z.boolean(),
  z.bigint(),
  z.symbol(),
])

export function exactText(value: RevisionChange['before']): string {
  const parsedText = textValue.safeParse(value)

  if (parsedText.success) return parsedText.data

  if (value === null) return 'null'

  if (value === undefined) return t('projects.diffReview.notPresent')

  const scalar = scalarValue.safeParse(value)

  if (scalar.success) return String(scalar.data)

  if (objectValue.safeParse(value).success)
    return JSON.stringify(value, null, 2)

  return z.coerce.string().parse(value)
}
