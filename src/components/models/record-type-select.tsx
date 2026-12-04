import { t } from '#/copy'
import { SearchableSelect } from '#/components/record-picker/searchable-select'
import { useModelTypes } from '#/components/models/model-subtype-data'
import { BUILT_IN_MODELS } from '#/lib/built-in-models'

export function RecordTypeSelect({
  value,
  onValueChange,
  disabled,
  ariaLabel,
}: {
  value: string
  onValueChange: (modelKey: string) => void
  disabled?: boolean
  ariaLabel?: string
}) {
  const types = useModelTypes()

  const builtIn = BUILT_IN_MODELS.filter((model) => model.host === 'record')

  const own = (types.data ?? []).filter(
    (type) => type.lifecycle !== 'retired' || type.key === value,
  )

  const known =
    builtIn.some((model) => model.key === value) ||
    own.some((type) => type.key === value)

  return (
    <SearchableSelect
      noun={t('library.models.edit.recordTypeNoun')}
      aria-label={ariaLabel}
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      placeholder={t('library.models.edit.chooseARecordType')}
    >
      <optgroup label={t('library.models.edit.builtInRecordTypes')}>
        {builtIn.map((model) => (
          <option key={model.key} value={model.key}>
            {model.name}
          </option>
        ))}
      </optgroup>
      {own.length > 0 ? (
        <optgroup label={t('library.models.edit.yourRecordTypes')}>
          {own.map((type) => (
            <option key={type.key} value={type.key}>
              {type.name}
            </option>
          ))}
        </optgroup>
      ) : null}
      {value && !known ? <option value={value}>{value}</option> : null}
    </SearchableSelect>
  )
}
