import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import { IconButton } from '#/components/ui/icon-button'
import { Input } from '#/components/ui/input'
import { Muted } from '#/components/ui/layout'
import { fieldKeyFromLabel } from '#/lib/built-in-models'
import type { ModelFieldDefinition } from '#/lib/model-fields'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  addFieldChoice,
  describeFieldAuthoringError,
  retireFieldChoice,
  updateFieldChoice,
} from './built-in-model-data'
import { t } from '#/copy'

type Choice = ModelFieldDefinition['options'][number]

function ChoiceRow({
  choice,
  first,
  last,
  busy,
  onRename,
  onMove,
  onRetire,
}: {
  choice: Choice
  first: boolean
  last: boolean
  busy: boolean
  onRename: (label: string) => void
  onMove: (direction: -1 | 1) => void
  onRetire: () => void
}) {
  const [label, setLabel] = useState(choice.label)

  function commit() {
    const next = label.trim()

    if (!next) setLabel(choice.label)
    else if (next !== choice.label) onRename(next)
  }

  return (
    <li className="flex items-center gap-1">
      <Input
        className="h-8 min-w-0 flex-1"
        value={label}
        aria-label={t('library.models.choices.nameOf', {
          label: choice.label,
        })}
        disabled={busy}
        onChange={(event) => setLabel(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
      />
      <IconButton
        icon="arrowUp"
        label={t('library.models.choices.moveUp', { label: choice.label })}
        disabled={busy || first}
        onClick={() => onMove(-1)}
      />
      <IconButton
        icon="arrowDown"
        label={t('library.models.choices.moveDown', { label: choice.label })}
        disabled={busy || last}
        onClick={() => onMove(1)}
      />
      <IconButton
        icon="archive"
        label={t('library.models.choices.retire', { label: choice.label })}
        disabled={busy}
        onClick={onRetire}
      />
    </li>
  )
}

export function FieldChoicesEditor({
  field,
  onChanged,
}: {
  field: ModelFieldDefinition
  onChanged: () => Promise<void>
}) {
  const [newLabel, setNewLabel] = useState('')

  const active = field.options
    .filter((option) => option.lifecycle !== 'retired')
    .sort((a, b) => a.displayOrder - b.displayOrder)

  const retired = field.options.filter(
    (option) => option.lifecycle === 'retired',
  )

  const change = useMutation({
    mutationFn: async (work: () => Promise<void>) => work(),
    onSuccess: onChanged,
  })

  function add() {
    const label = newLabel.trim()

    if (!label) return
    const taken = new Set(field.options.map((option) => option.key))

    change.mutate(async () => {
      await addFieldChoice(notebookDataClient, {
        definitionId: field.id,
        key: fieldKeyFromLabel(label, taken),
        label,
        displayOrder: (active.at(-1)?.displayOrder ?? 0) + 1,
      })
      setNewLabel('')
    })
  }

  function move(index: number, direction: -1 | 1) {
    const other = index + direction

    if (!active[index] || !active[other]) return
    const next = [...active]

    next[index] = active[other]
    next[other] = active[index]

    change.mutate(async () => {
      await Promise.all(
        next.map(async (choice, position) => {
          if (choice.displayOrder === position + 1) return

          await updateFieldChoice(notebookDataClient, {
            optionId: choice.id,
            label: choice.label,
            displayOrder: position + 1,
          })
        }),
      )
    })
  }

  return (
    <div className="flex flex-col gap-2">
      <ul
        aria-label={t('library.models.choices.list')}
        className="m-0 flex list-none flex-col gap-1 p-0"
      >
        {active.map((choice, index) => (
          <ChoiceRow
            key={`${choice.id}:${choice.label}:${choice.displayOrder}`}
            choice={choice}
            first={index === 0}
            last={index === active.length - 1}
            busy={change.isPending}
            onRename={(label) =>
              change.mutate(() =>
                updateFieldChoice(notebookDataClient, {
                  optionId: choice.id,
                  label,
                  displayOrder: choice.displayOrder,
                }),
              )
            }
            onMove={(direction) => move(index, direction)}
            onRetire={() =>
              change.mutate(() =>
                retireFieldChoice(notebookDataClient, choice.id),
              )
            }
          />
        ))}
      </ul>
      <form
        className="flex items-center gap-1"
        onSubmit={(event) => {
          event.preventDefault()
          add()
        }}
      >
        <Input
          className="h-8 min-w-0 flex-1"
          value={newLabel}
          placeholder={t('library.models.choices.newPlaceholder')}
          aria-label={t('library.models.choices.newLabel')}
          disabled={change.isPending}
          onChange={(event) => setNewLabel(event.target.value)}
        />
        <Button
          type="submit"
          size="sm"
          disabled={change.isPending || newLabel.trim() === ''}
        >
          {t('library.models.choices.add')}
        </Button>
      </form>
      {change.isError ? (
        <p role="alert" className="m-0 text-label text-danger-text">
          {describeFieldAuthoringError(change.error)}
        </p>
      ) : null}
      {retired.length ? (
        <Muted>
          {t('library.models.choices.retired', {
            labels: retired.map((option) => option.label).join(', '),
          })}
        </Muted>
      ) : null}
    </div>
  )
}
