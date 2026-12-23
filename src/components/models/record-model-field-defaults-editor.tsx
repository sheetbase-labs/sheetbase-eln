import { z } from 'zod'

import { Field, Input } from '#/components/ui/input'
import { t } from '#/copy'
import type { ModelMetadataPatch } from '#/lib/model-fields'
import type { RecordModelVersionDefinition } from '#/lib/record-model-versions'
import { SectionHeading } from '#/components/ui/section-heading'
import { ChoiceCheckbox } from '#/components/ui/choice'

type VersionField = RecordModelVersionDefinition['fields'][number]

export function RecordModelFieldDefaultsEditor({
  field,
  numeric,
  onChange,
}: {
  field: VersionField
  numeric: boolean
  onChange: (patch: ModelMetadataPatch<VersionField>) => void
}) {
  function updateValidation(bound: 'min' | 'max', raw: string) {
    const validation = { ...field.validation }

    if (raw === '') delete validation[bound]
    else validation[bound] = Number(raw)
    onChange({ validation })
  }

  const defaultNumber = z.number().safeParse(field.default_value)

  const defaultText = defaultNumber.success ? String(defaultNumber.data) : ''

  return (
    <div className="flex flex-col gap-3 border-t border-border-subtle pt-3">
      <SectionHeading as="h4" level="small">
        {t('library.models.recordModelVersionEditor.validationAndDefaults')}
      </SectionHeading>
      <ChoiceCheckbox
        variant="plain"
        checked={!field.nullable}
        onCheckedChange={(checked) => onChange({ nullable: !checked })}
        title={t(
          'library.models.recordModelVersionEditor.requiredForNewRecords',
        )}
      />
      {numeric ? (
        <div className="grid grid-cols-2 gap-2">
          {(['min', 'max'] as const).map((bound) => (
            <Field
              key={bound}
              label={
                bound === 'min'
                  ? t('library.models.recordModelVersionEditor.minimum')
                  : t('library.models.recordModelVersionEditor.maximum')
              }
            >
              <Input
                type="number"
                step="any"
                value={
                  field.validation[bound] === undefined
                    ? ''
                    : String(field.validation[bound])
                }
                onChange={(event) =>
                  updateValidation(bound, event.target.value)
                }
              />
            </Field>
          ))}
          <Field
            label={t(
              'library.models.recordModelVersionEditor.defaultForNewRecords',
            )}
          >
            <Input
              type="number"
              step="any"
              value={defaultText}
              onChange={(event) =>
                onChange({
                  default_value:
                    event.target.value === ''
                      ? null
                      : Number(event.target.value),
                })
              }
            />
          </Field>
        </div>
      ) : null}
    </div>
  )
}
