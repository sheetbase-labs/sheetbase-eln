import { useState } from 'react'

import { Field } from '#/components/ui/input'
import { Section } from '#/components/ui/layout'
import { Textarea } from '#/components/ui/textarea'
import { resolveProjectChoices } from '#/lib/project-choices'
import type { WorkspaceGeneral } from '#/lib/workspace-general'
import { t } from '#/copy'

type Choices = WorkspaceGeneral['projectChoices']

export function parseChoiceLines(text: string): string[] {
  return [
    ...new Set(
      text
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    ),
  ]
}

function ChoiceList({
  label,
  hint,
  list,
  disabled,
  onChange,
}: {
  label: string
  hint: string
  list: string[]
  disabled: boolean
  onChange: (list: string[]) => void
}) {
  const [text, setText] = useState(list.join('\n'))

  // Keep what is typed, trailing blank lines included, until the saved list
  // really differs from it (an Undo, or the first load).
  const typed = parseChoiceLines(text)

  if (typed.join('\n') !== list.join('\n')) setText(list.join('\n'))

  return (
    <Field label={label} hint={hint}>
      <Textarea
        rows={6}
        value={text}
        disabled={disabled}
        onChange={(event) => {
          setText(event.target.value)
          onChange(parseChoiceLines(event.target.value))
        }}
      />
    </Field>
  )
}

export function ProjectChoicesSettings({
  choices,
  disabled,
  onChange,
}: {
  choices: Choices
  disabled: boolean
  onChange: (choices: Choices) => void
}) {
  const shown = resolveProjectChoices(choices)

  return (
    <Section
      title={t('settings.general.projectChoices')}
      description={t('settings.general.projectChoicesHint')}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <ChoiceList
          label={t('settings.general.projectModalities')}
          hint={t('settings.general.projectChoiceLines')}
          list={shown.modalities}
          disabled={disabled}
          onChange={(modalities) => onChange({ ...choices, modalities })}
        />
        <ChoiceList
          label={t('settings.general.projectStages')}
          hint={t('settings.general.projectChoiceLines')}
          list={shown.stages}
          disabled={disabled}
          onChange={(stages) => onChange({ ...choices, stages })}
        />
      </div>
    </Section>
  )
}
