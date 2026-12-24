import { displayTimeOrDuration } from '#/lib/time-duration'
import { z } from 'zod'
import { modelFieldValueText, parseModelFieldInput } from '#/lib/model-fields'
import type {
  ModelFieldDefinition,
  ModelFieldRecordValues,
} from '#/lib/model-fields'

export function initialModelFieldValues(
  fields: readonly ModelFieldDefinition[],
  stored: ModelFieldRecordValues['customFields'] | null | undefined,
): Record<string, string | boolean> {
  const values = new Map<string, string | boolean>()

  for (const field of fields) {
    const raw = stored?.[field.fieldName]

    if (field.logicalType === 'boolean') {
      values.set(field.fieldName, raw === true)
    } else {
      values.set(
        field.fieldName,
        raw === null || raw === undefined
          ? ''
          : field.logicalType === 'duration'
            ? displayTimeOrDuration('duration', raw)
            : field.logicalType === 'time'
              ? displayTimeOrDuration('time', raw).slice(0, 8)
              : modelFieldValueText(raw),
      )
    }
  }

  return Object.fromEntries(values)
}

export function changedModelFieldValues(
  fields: readonly ModelFieldDefinition[],
  initial: Record<string, string | boolean>,
  current: Record<string, string | boolean>,
): Record<string, ReturnType<typeof parseModelFieldInput>> {
  const changes = new Map<string, ReturnType<typeof parseModelFieldInput>>()

  for (const field of fields) {
    const before = initial[field.fieldName]
    const after = current[field.fieldName]

    if (after === before) continue

    if (after === '') {
      if (field.nullable) changes.set(field.fieldName, null)
      continue
    }

    changes.set(field.fieldName, parseModelFieldInput(field, after))
  }

  return Object.fromEntries(changes)
}

export function describeFieldEditError(cause: unknown): string {
  const parsed = z.object({ code: z.string() }).safeParse(cause)
  const code = parsed.success ? parsed.data.code : ''

  // The data proxy sends some codes as categories (src/lib/errors.ts).
  if (code === 'SB001' || code === 'stale_version')
    return 'Someone else changed this record while you were editing. Check their change, then save yours again.'

  if (code === 'SB011')
    return 'This record is locked, so its fields cannot be edited. An admin can unlock it.'

  if (code === 'SB004' || code === 'invalid_transition')
    return 'This record is archived and cannot be edited.'

  if (code === '42501' || code === 'permission_denied')
    return 'You don’t have access to edit this record.'

  return cause instanceof Error ? cause.message : 'Could not save the changes.'
}
