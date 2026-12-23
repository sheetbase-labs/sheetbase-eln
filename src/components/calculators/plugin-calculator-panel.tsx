import { useState } from 'react'
import { z } from 'zod'

import {
  FieldForm,
  fieldLabel,
  formatFieldValue,
  readFieldValues,
} from '#/components/plugins/field-form'
import type {
  FieldValues,
  ReadFieldValues,
} from '#/components/plugins/field-form'
import { Button } from '#/components/ui/button'
import { Select } from '#/components/ui/select'
import { t } from '#/copy'
import { runPluginCallable } from '#/lib/extensions/use-extension-points'
import type { PluginRunAnswer } from '#/lib/extensions/use-extension-points'
import type { RunnerItem } from '#/lib/extensions/runner-points'
import type { ExtensionOperationDeclaration } from '#/lib/extensions/points'
import { Field } from '#/components/ui/input'
import { Card } from '#/components/ui/card'
import { DescriptionList } from '#/components/ui/layout'

type Calculator = RunnerItem<ExtensionOperationDeclaration>

type PluginInput = Extract<ReadFieldValues, { ok: true }>['input']

const pluginNumber = z.number()

export interface PluginAnswer {
  value: number
  unitLabel: string
  label: string
  workings: string
  note?: string
}

interface PluginRun {
  input: PluginInput
  output: PluginRunAnswer['output']
}

type PluginRunState =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'error'; error: Error }
  | { status: 'success'; data: PluginRun }

function pluginAnswer(
  calculator: Calculator,
  run: PluginRun,
): PluginAnswer | null {
  const outputs = calculator.declaration.outputs
  let first: (typeof outputs)[number] | null = null
  let value = 0

  for (const field of outputs) {
    if (field.type !== 'number' && field.type !== 'integer') continue
    const reading = pluginNumber.safeParse(run.output[field.name])

    if (!reading.success) continue
    first = field
    value = reading.data
    break
  }

  if (!first) return null

  const inputs = calculator.declaration.inputs
    .filter((field) => run.input[field.name] !== undefined)
    .map(
      (field) =>
        `${fieldLabel(field)} ${formatFieldValue(run.input[field.name])}${field.unit ? ` ${field.unit}` : ''}`,
    )
    .join(', ')

  const others = outputs
    .filter((field) => field !== first && run.output[field.name] != null)
    .map(
      (field) =>
        `${fieldLabel(field)} ${formatFieldValue(run.output[field.name])}${field.unit ? ` ${field.unit}` : ''}`,
    )
    .join(' · ')

  return {
    value,
    unitLabel: first.unit ?? '',
    label: `${calculator.declaration.title}: ${fieldLabel(first)}`,
    workings: t('calculators.plugin.workings', {
      title: calculator.declaration.title,
      plugin: calculator.extensionName,
      inputs,
    }),
    note: others || undefined,
  }
}

export function PluginCalculatorPanel({
  calculators,
  onAnswer,
}: {
  calculators: Calculator[]
  onAnswer: (answer: PluginAnswer | null) => void
}) {
  const [name, setName] = useState(calculators[0]?.name ?? '')
  const [values, setValues] = useState<FieldValues>({})
  const active = calculators.find((c) => c.name === name) ?? calculators[0]
  const [missing, setMissing] = useState<string | null>(null)
  const [run, setRun] = useState<PluginRunState>({ status: 'idle' })

  const runCalculator = async (input: PluginInput) => {
    setRun({ status: 'pending' })

    try {
      const data = {
        input,
        ...(await runPluginCallable({
          extensionKey: active.extensionKey,
          itemId: active.id,
          input,
        })),
      }

      setRun({ status: 'success', data })
      onAnswer(pluginAnswer(active, data))
    } catch (cause) {
      setRun({
        status: 'error',
        error: cause instanceof Error ? cause : new Error(String(cause)),
      })
    }
  }

  function forget() {
    setRun({ status: 'idle' })
    onAnswer(null)
  }

  const calculate = () => {
    const read = readFieldValues(active.declaration.inputs, values)

    if (!read.ok) {
      setMissing(read.missing[0])

      return
    }

    setMissing(null)
    void runCalculator(read.input)
  }

  const outputs = active.declaration.outputs
  const result = run.status === 'success' ? run.data : undefined
  const error = run.status === 'error' ? run.error : undefined
  const pending = run.status === 'pending'

  return (
    <div className="grid gap-3">
      <Field label={t('calculators.plugin.choose')}>
        <Select
          value={active.name}
          aria-label={t('calculators.plugin.choose')}
          onChange={(event) => {
            setName(event.target.value)
            setValues({})
            setMissing(null)
            forget()
          }}
        >
          {calculators.map((calculator) => (
            <option key={calculator.name} value={calculator.name}>
              {calculator.declaration.title}
            </option>
          ))}
        </Select>
      </Field>
      <p className="text-label text-fg-muted">
        {active.declaration.description}{' '}
        {t('calculators.plugin.from', { name: active.extensionName })}
      </p>
      <FieldForm
        fields={active.declaration.inputs}
        values={values}
        onChange={(next) => {
          setValues(next)

          if (result) forget()
        }}
      />
      <div>
        <Button variant="secondary" disabled={pending} onClick={calculate}>
          {pending
            ? t('calculators.plugin.calculating')
            : t('calculators.plugin.calculate')}
        </Button>
      </div>
      {missing || error ? (
        <p className="text-label text-danger-text" role="status">
          {missing
            ? t('calculators.plugin.needsInputs', { name: missing })
            : t('calculators.plugin.failed', {
                reason: error?.message ?? '',
              })}
        </p>
      ) : null}
      {result ? (
        <Card
          role="group"
          tone="plain"
          aria-label={t('calculators.plugin.outputs')}
        >
          <DescriptionList
            labelWidth={160}
            className="text-body"
            items={outputs
              .filter((field) => result.output[field.name] !== undefined)
              .map((field) => [
                fieldLabel(field),
                <span
                  key={field.name}
                  className="block text-right tabular-nums"
                >
                  {formatFieldValue(result.output[field.name])}
                  {field.unit ? ` ${field.unit}` : ''}
                </span>,
              ])}
          />
        </Card>
      ) : null}
    </div>
  )
}
