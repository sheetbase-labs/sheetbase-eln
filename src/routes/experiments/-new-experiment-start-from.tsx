import { useState } from 'react'

import { Icon } from '#/components/icons'
import { Field, Input } from '#/components/ui/input'
import type { PickerOption } from '#/components/record-picker/entity-picker'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

import type {
  AskedParameterRow,
  StartFrom,
  TemplateRow,
} from './-new-experiment-form-data'
import { templateOutline } from './-new-experiment-outline'
import type { TemplateOutline } from './-new-experiment-outline'
import { Button } from '#/components/ui/button'
import { SectionHeading } from '#/components/ui/section-heading'

interface StartChoice {
  key: string
  kind: StartFrom
  id: string
  label: string
  detail: string
  group: string
}

function choicesOf(
  templateOptions: PickerOption[],
  protocolOptions: PickerOption[],
): StartChoice[] {
  return [
    {
      key: 'blank',
      kind: 'blank',
      id: '',
      label: t('projects.newExperiment.blank'),
      detail: t('projects.newExperiment.blankHint'),
      group: '',
    },
    ...templateOptions.map((option) => ({
      key: `template:${option.id}`,
      kind: 'template' as const,
      id: option.id,
      label: option.label,
      detail: option.detail ?? '',
      group: t('projects.newExperiment.templatesGroup'),
    })),
    ...protocolOptions.map((option) => ({
      key: `protocol:${option.id}`,
      kind: 'protocol' as const,
      id: option.id,
      label: option.label,
      detail: option.identifier ?? '',
      group: t('projects.newExperiment.protocolsGroup'),
    })),
  ]
}

interface StartListProps {
  choices: StartChoice[]
  currentKey: string
  templatesLoading: boolean
  templateError: string | undefined
  isTemplate: boolean
  onChoose: (kind: StartFrom, id: string) => void
}

function StartList({
  choices,
  currentKey,
  templatesLoading,
  templateError,
  isTemplate,
  onChoose,
}: StartListProps) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()

  const shown = choices.filter(
    (choice) =>
      choice.kind === 'blank' ||
      !needle ||
      `${choice.label} ${choice.detail}`.toLowerCase().includes(needle),
  )

  let lastGroup: string | null = null

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t('projects.newExperiment.searchStarts')}
        aria-label={t('projects.newExperiment.searchStarts')}
      />
      <div
        role="radiogroup"
        aria-label={t('projects.newExperiment.startFrom')}
        className="flex max-h-80 flex-col overflow-y-auto"
      >
        {shown.map((choice) => {
          const heading = choice.group !== lastGroup ? choice.group : ''
          lastGroup = choice.group

          return (
            <div key={choice.key}>
              {heading ? (
                <p className="px-2 pb-1 pt-3 text-caption font-semibold text-fg-muted">
                  {heading}
                </p>
              ) : null}
              <StartRow
                choice={choice}
                selected={choice.key === currentKey}
                onChoose={onChoose}
              />
            </div>
          )
        })}
        {templatesLoading ? (
          <p className="px-2.5 py-2 text-caption text-fg-muted">
            {t('projects.newExperiment.loadingTemplates')}
          </p>
        ) : null}
        {needle && shown.length === 1 ? (
          <p className="px-2.5 py-2 text-caption text-fg-muted">
            {t('projects.newExperiment.noStartMatches')}
          </p>
        ) : null}
      </div>
      {isTemplate && templateError ? (
        <p role="alert" className="text-caption text-danger">
          {templateError}
        </p>
      ) : null}
    </div>
  )
}

const KIND_ICON = {
  blank: 'edit',
  template: 'table',
  protocol: 'file',
} as const

function StartRow({
  choice,
  selected,
  onChoose,
}: {
  choice: StartChoice
  selected: boolean
  onChoose: (kind: StartFrom, id: string) => void
}) {
  return (
    <Button
      variant="quiet"
      role="radio"
      aria-checked={selected}
      onClick={() => onChoose(choice.kind, choice.id)}
      className={cn(
        'h-auto w-full justify-start gap-2.5 whitespace-normal px-2.5 py-2 text-left text-prose font-normal active:scale-100 max-md:h-auto max-md:px-2.5',
        selected && 'bg-selection hover:bg-selection',
      )}
    >
      <Icon
        name={KIND_ICON[choice.kind]}
        size={16}
        className="shrink-0 text-fg-muted"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{choice.label}</span>
        {choice.detail ? (
          <span className="block truncate text-caption text-fg-muted">
            {choice.detail}
          </span>
        ) : null}
      </span>
      {selected ? <Icon name="check" size={14} className="shrink-0" /> : null}
    </Button>
  )
}

function StartPreview({
  label,
  startFrom,
  outline,
  parameters,
  onParameter,
}: {
  label: string
  startFrom: StartFrom
  outline: TemplateOutline | null
  parameters: AskedParameterRow[]
  onParameter: (id: string, value: string) => void
}) {
  return (
    <div
      aria-live="polite"
      className="min-w-0 border-t pt-4 md:border-l md:border-t-0 md:pl-6 md:pt-0"
    >
      <p className="text-caption font-semibold text-fg-muted">
        {t('projects.newExperiment.previewTitle')}
      </p>
      <p className="mt-1 text-doc text-fg">{label}</p>
      {startFrom === 'blank' ? (
        <p className="mt-2 text-prose text-fg-muted">
          {t('projects.newExperiment.previewBlank')}
        </p>
      ) : null}
      {startFrom === 'protocol' ? (
        <p className="mt-2 text-prose text-fg-muted">
          {t('projects.newExperiment.previewProtocol')}
        </p>
      ) : null}
      {outline ? <OutlineList outline={outline} /> : null}
      {startFrom === 'template' && parameters.length > 0 ? (
        <div className="mt-4 flex flex-col gap-3 border-t pt-4">
          {parameters.map((parameter) => (
            <Field
              key={parameter.id}
              label={parameter.label}
              required
              error={parameter.error}
            >
              <Input
                value={parameter.value}
                onChange={(event) =>
                  onParameter(parameter.id, event.target.value)
                }
              />
            </Field>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function OutlineList({ outline }: { outline: TemplateOutline }) {
  if (outline.lines.length === 0) {
    return (
      <p className="mt-2 text-prose text-fg-muted">
        {t('projects.newExperiment.previewEmpty')}
      </p>
    )
  }

  return (
    <ol className="mt-3 flex flex-col text-prose">
      {outline.lines.map((line) => (
        <li
          key={line.id}
          className={cn(
            'flex items-baseline gap-2 py-1',
            line.kind === 'part'
              ? 'mt-2 font-semibold text-fg'
              : 'pl-3 text-fg',
          )}
        >
          <span className="min-w-0 flex-1 truncate">{line.label}</span>
          {line.note ? (
            <span className="shrink-0 text-caption text-fg-muted">
              {line.note}
            </span>
          ) : null}
        </li>
      ))}
      {outline.more > 0 ? (
        <li className="pl-3 pt-1 text-caption text-fg-muted">
          {t('projects.newExperiment.previewMore', { count: outline.more })}
        </li>
      ) : null}
    </ol>
  )
}

export function StartFromFields({
  startFrom,
  onChoose,
  effectiveProtocolVersionId,
  protocolOptions,
  templateError,
  templateId,
  templateOptions,
  templates,
  templatesLoading,
  parameters,
  onParameter,
}: {
  startFrom: StartFrom
  onChoose: (kind: StartFrom, id: string) => void
  effectiveProtocolVersionId: string
  protocolOptions: PickerOption[]
  templateError: string | undefined
  templateId: string
  templateOptions: PickerOption[]
  templates: TemplateRow[]
  templatesLoading: boolean
  parameters: AskedParameterRow[]
  onParameter: (id: string, value: string) => void
}) {
  const choices = choicesOf(templateOptions, protocolOptions)

  const currentKey =
    startFrom === 'template'
      ? `template:${templateId}`
      : startFrom === 'protocol'
        ? `protocol:${effectiveProtocolVersionId}`
        : 'blank'

  const current = choices.find((choice) => choice.key === currentKey)
  const template = templates.find((row) => row.id === templateId)

  const outline =
    startFrom === 'template'
      ? templateOutline(
          (template?.published ?? template?.latest)?.configuration,
        )
      : null

  return (
    <section
      aria-labelledby="start-from-title"
      className="flex flex-col gap-3 border-b pb-6"
    >
      <div>
        <SectionHeading id="start-from-title">
          {t('projects.newExperiment.whatRunning')}
        </SectionHeading>
        <p className="text-label text-fg-muted">
          {t('projects.newExperiment.whatRunningHint')}
        </p>
      </div>
      <div className="grid gap-6 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <StartList
          choices={choices}
          currentKey={currentKey}
          templatesLoading={templatesLoading}
          templateError={templateError}
          isTemplate={startFrom === 'template'}
          onChoose={onChoose}
        />
        <StartPreview
          label={current?.label ?? t('projects.newExperiment.blank')}
          startFrom={startFrom}
          outline={outline}
          parameters={parameters}
          onParameter={onParameter}
        />
      </div>
    </section>
  )
}
