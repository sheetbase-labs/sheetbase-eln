import { z } from 'zod'

import { Checkbox } from '#/components/ui/checkbox'
import { Field, Input } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { t } from '#/copy'
import type { OperationInput } from '#/lib/operations/descriptor'
import type {
  PipelineParameter,
  PipelineStepAction,
} from '#/lib/pipelines/config'
import type { TableSource } from './plugin-step-sources'

type ArgumentValue = PipelineStepAction['arguments'][string]

const referenceSchema = z.object({ $ref: z.string() })

interface ArgumentFieldProps {
  input: OperationInput
  isTable: boolean
  value: ArgumentValue | undefined
  parameters: PipelineParameter[]
  tableSources: TableSource[]
  rows?: boolean
  onChange: (value: ArgumentValue | undefined) => void
}

export function ArgumentField(props: ArgumentFieldProps) {
  if (props.isTable) return <TableArgumentField {...props} />

  if (props.input.type === 'bool') return <BoolArgumentField {...props} />

  return <ScalarArgumentField {...props} />
}

function fieldCaption(input: OperationInput): string {
  const label = input.name.replaceAll('_', ' ')

  return label.charAt(0).toUpperCase() + label.slice(1)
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
    <label className="flex items-center gap-2 text-body text-fg">
      <Checkbox
        checked={value === true}
        onCheckedChange={(next) => onChange(next === true)}
      />
      {fieldCaption(input)}
    </label>
  )
}

function ScalarArgumentField({
  input,
  value,
  parameters,
  rows = false,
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
          <Input
            className="mono text-xs"
            aria-label={t('data.stepList.rowColumn', { name: caption })}
            value={ref?.slice('row.'.length) ?? ''}
            onChange={(event) =>
              onChange({ $ref: `row.${event.target.value.trim()}` })
            }
          />
        ) : null}
        {mode === 'typed' ? (
          <Input
            value={typed.success ? String(typed.data) : ''}
            inputMode={numeric ? 'decimal' : undefined}
            onChange={(event) => {
              const text = event.target.value

              if (text === '') return onChange(undefined)

              if (numeric) {
                const n = Number(text)

                return onChange(Number.isFinite(n) ? n : text)
              }

              onChange(text)
            }}
          />
        ) : null}
      </div>
    </Field>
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
