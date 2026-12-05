import { t } from '#/copy'
import type { FillField } from '#/lib/assist-fill'

const FILLABLE_TYPES = new Set(['text', 'integer', 'decimal', 'date'])

export function addedFillFields(
  fields: readonly {
    fieldName: string
    label: string
    logicalType: string
  }[],
): FillField[] {
  return fields.flatMap((field) =>
    FILLABLE_TYPES.has(field.logicalType)
      ? [
          {
            key: `field:${field.fieldName}`,
            label: field.label,
            hint:
              field.logicalType === 'date'
                ? t('library.fill.hintDate')
                : field.logicalType === 'text'
                  ? undefined
                  : t('library.fill.hintNumber'),
          },
        ]
      : [],
  )
}
