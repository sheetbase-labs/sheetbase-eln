import { PickerMultiSelect } from '#/components/record-picker/entity-picker'
import { Field } from '#/components/ui/input'
import { t } from '#/copy'
import { experimentOptions } from './use-submitted-experiments'
import type { useSubmittedExperiments } from './use-submitted-experiments'

export function SubmittedExperimentsField({
  label,
  hint,
  submitted,
  values,
  onChange,
  error,
}: {
  label: string
  hint?: string
  submitted: ReturnType<typeof useSubmittedExperiments>
  values: string[]
  onChange: (ids: string[]) => void
  error?: string
}) {
  return (
    <Field label={label} error={error} hint={hint}>
      <PickerMultiSelect
        noun={t('projects.reports.compare.noun')}
        values={values}
        disabled={submitted.data?.length === 0}
        options={experimentOptions(submitted.data)}
        onChange={onChange}
      />
    </Field>
  )
}
