import { z } from 'zod'

import { ChoiceCheckbox } from '#/components/ui/choice'
import { Field, Input } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { t } from '#/copy'
import type { OperationInput } from '#/lib/operations/descriptor'
import type {
  PipelineParameter,
  PipelineStepAction,
} from '#/lib/pipelines/config'
import { argumentLabel } from './step-list/kinds'
import type { TableSource } from './plugin-step-sources'
import { readNumber, useDraftText } from './use-draft-text'

type ArgumentValue = PipelineStepAction['arguments'][string]

const referenceSchema = z.object({ $ref: z.string() })

interface ArgumentFieldProps {
  input: OperationInput
  isTable: boolean
  value: ArgumentValue | undefined
  parameters: PipelineParameter[]
  tableSources: TableSource[]
  rows?: boolean
  /** Columns a row brings, once they are known. */
  columns?: readonly string[]
  onChange: (value: ArgumentValue | undefined) => void
}

export function ArgumentField(props: ArgumentFieldProps) {
  if (props.isTable) return <TableArgumentField {...props} />

  if (props.input.type === 'bool') return <BoolArgumentField {...props} />

  return <ScalarArgumentField {...props} />
}

function fieldCaption(input: OperationInput): string {
  return argumentLabel(input.name)
}

function TableArgumentField({
  input,
  value,
  tableSources,
  onChange,
}: ArgumentFieldProps) {
  const caption = fieldCaption(input)
  const reference = referenceSchema.safeParse(value)

  const current = reference.success
    ? reference.data.$ref
    : (tableSources.at(0)?.ref ?? 'previous')

  return (
    <Field label={caption} hint={input.description} required={input.required}>
      <Select
        value={current}
        aria-label={caption}
        onChange={(event) => onChange({ $ref: event.target.value })}
      >
        {tableSources.map((source) => (
          <option key={source.ref} value={source.ref}>
            {source.label}
          </option>
        ))}
      </Select>
    </Field>
  )
}

function BoolArgumentField({ input, value, onChange }: ArgumentFieldProps) {
  return (
    <ChoiceCheckbox
      variant="plain"
      title={fieldCaption(input)}
      checked={value === true}
      onCheckedChange={(next) => onChange(next === true)}
    />
  )
}

function ScalarArgumentField({
  input,
  value,
  parameters,
  rows = false,
  columns = [],
  onChange,
}: ArgumentFieldProps) {
  const caption = fieldCaption(input)
  const reference = referenceSchema.safeParse(value)

  const matching = parameters.filter((parameter) =>
    input.type === 'num' || input.type === 'int'
      ? ['number', 'integer', 'decimal'].includes(parameter.type)
      : true,
  )

  const ref = reference.success ? reference.data.$ref : null

  const mode = ref?.startsWith('parameters.')
    ? ref
    : ref?.startsWith('row.')
      ? 'row'
      : 'typed'

  const typed = z.union([z.string(), z.number()]).safeParse(value)
  const numeric = input.type === 'num' || input.type === 'int'

  const draft = useDraftText<string | number | undefined>(
    typed.success ? typed.data : undefined,
    (stored) => String(stored ?? ''),
    (text) => (numeric ? readNumber(text) : undefined) ?? (text || undefined),
  )

  return (
    <Field label={caption} hint={input.description} required={input.required}>
      <div className="flex flex-col gap-1.5">
        {matching.length > 0 || rows ? (
          <ReferenceSelect
            caption={caption}
            mode={mode}
            rows={rows}
            parameters={matching}
            onChange={onChange}
          />
        ) : null}
        {mode === 'row' ? (
          <RowColumnField
            caption={caption}
            column={ref?.slice('row.'.length) ?? ''}
            columns={columns}
            onChange={(column) => onChange({ $ref: `row.${column}` })}
          />
        ) : null}
        {mode === 'typed' ? (
          <Input
            value={draft.text}
            inputMode={numeric ? 'decimal' : undefined}
            onChange={(event) => onChange(draft.read(event.target.value))}
          />
        ) : null}
      </div>
    </Field>
  )
}

function RowColumnField({
  caption,
  column,
  columns,
  onChange,
}: {
  caption: string
  column: string
  columns: readonly string[]
  onChange: (column: string) => void
}) {
  const label = t('data.stepList.rowColumn', { name: caption })

  if (!columns.length)
    return (
      <Input
        className="mono text-caption"
        aria-label={label}
        value={column}
        onChange={(event) => onChange(event.target.value.trim())}
      />
    )

  return (
    <Select
      size="sm"
      aria-label={label}
      value={column}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{t('data.stepList.chooseColumn')}</option>
      {[...new Set([...columns, column || columns[0]])].map((name) => (
        <option key={name} value={name}>
          {name}
        </option>
      ))}
    </Select>
  )
}

function ReferenceSelect({
  caption,
  mode,
  rows,
  parameters,
  onChange,
}: {
  caption: string
  mode: string
  rows: boolean
  parameters: PipelineParameter[]
  onChange: (value: ArgumentValue | undefined) => void
}) {
  return (
    <Select
      size="sm"
      aria-label={t('data.pluginSteps.takenFrom', { name: caption })}
      value={mode}
      onChange={(event) =>
        onChange(
          event.target.value === 'typed'
            ? undefined
            : event.target.value === 'row'
              ? { $ref: 'row.' }
              : { $ref: event.target.value },
        )
      }
    >
      <option value="typed">{t('data.pluginSteps.typedHere')}</option>
      {rows ? (
        <option value="row">{t('data.stepList.columnOfRow')}</option>
      ) : null}
      {parameters.map((parameter) => (
        <option key={parameter.name} value={`parameters.${parameter.name}`}>
          {t('data.pluginSteps.fromParameter', { name: parameter.name })}
        </option>
      ))}
    </Select>
  )
}
