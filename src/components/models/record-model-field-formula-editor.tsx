import { Field, Input } from '#/components/ui/input'
import { ChoiceCheckbox } from '#/components/ui/choice'
import { Notice } from '#/components/ui/alert'
import { t } from '#/copy'
import type { ModelMetadataPatch } from '#/lib/model-fields'
import { checkRecordFormula, recordFormulaOf } from '#/lib/record-formula'
import { recordFormulaFieldOf } from './record-model-fields'
import type { RecordModelVersionDefinition } from '#/lib/record-model-versions'

type VersionField = RecordModelVersionDefinition['fields'][number]

const RESULT_TYPES = ['integer', 'decimal', 'text']

/**
 * Makes a field calculated: the app works its value out from the other fields
 * of the record and shows it read-only. The unit comes from the fields read.
 */
export function RecordModelFieldFormulaEditor({
  field,
  siblings,
  onChange,
}: {
  field: VersionField
  siblings: readonly VersionField[]
  onChange: (patch: ModelMetadataPatch<VersionField>) => void
}) {
  const formula = recordFormulaOf(field)
  const calculated = formula !== null

  if (!calculated && !RESULT_TYPES.includes(field.logical_type)) return null

  const check = calculated
    ? checkRecordFormula({
        formula,
        fieldName: field.field_name,
        resultType: field.logical_type,
        fields: siblings.map(recordFormulaFieldOf),
      })
    : null

  function setFormula(next: string) {
    const result = checkRecordFormula({
      formula: next,
      fieldName: field.field_name,
      resultType: field.logical_type,
      fields: siblings.map(recordFormulaFieldOf),
    })

    onChange({
      validation: { formula: next },
      nullable: true,
      default_value: undefined,
      required_for: null,
      quantity:
        result.ok && field.logical_type !== 'text' && result.quantity
          ? { ...result.quantity }
          : null,
    })
  }

  return (
    <div className="flex flex-col gap-3 border-t border-border-subtle pt-3">
      <ChoiceCheckbox
        variant="plain"
        checked={calculated}
        onCheckedChange={(checked) => {
          if (checked) setFormula('=')
          else
            onChange({
              validation: {},
              quantity: field.quantity,
            })
        }}
        title={t('library.models.recordModelVersionEditor.calculatedField')}
      >
        {t('library.models.recordModelVersionEditor.calculatedFieldHint')}
      </ChoiceCheckbox>
      {calculated ? (
        <Field
          label={t('library.models.recordModelVersionEditor.formula')}
          hint={t('library.models.recordModelVersionEditor.formulaHint')}
        >
          <Input
            className="mono"
            value={formula}
            aria-label={t('library.models.recordModelVersionEditor.formula')}
            placeholder={t(
              'library.models.recordModelVersionEditor.formulaExample',
            )}
            onChange={(event) => setFormula(event.target.value)}
          />
        </Field>
      ) : null}
      {check && !check.ok && formula !== null && formula.trim() !== '=' ? (
        <Notice tone="warn">{check.message}</Notice>
      ) : null}
    </div>
  )
}
