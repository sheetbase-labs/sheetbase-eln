import { useState } from 'react'

import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { IconButton } from '#/components/ui/icon-button'
import { Field, FieldRow, Input } from '#/components/ui/input'
import { Muted } from '#/components/ui/layout'
import { t } from '#/copy'
import { Card } from '#/components/ui/card'

export interface PhaseItem {
  id: string
  name: string
  milestoneCount: number
}

/** Add, rename, reorder and delete the phases of a project's plan. */
export function PhasesDialog({
  phases,
  busy,
  onClose,
  onAdd,
  onRename,
  onMove,
  onDelete,
}: {
  phases: PhaseItem[]
  busy: boolean
  onClose: () => void
  onAdd: (name: string) => void
  onRename: (id: string, name: string) => void
  onMove: (id: string, direction: -1 | 1) => void
  onDelete: (id: string) => void
}) {
  const [name, setName] = useState('')
  const [confirming, setConfirming] = useState<string | null>(null)

  const taken = (value: string, except?: string) =>
    phases.some(
      (phase) =>
        phase.id !== except &&
        phase.name.trim().toLowerCase() === value.trim().toLowerCase(),
    )

  const add = () => {
    if (!name.trim() || taken(name)) return
    onAdd(name.trim())
    setName('')
  }

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="w-[min(560px,calc(100vw-32px))]">
        <DialogHeader
          title={t('projects.projectMilestones.phases.title')}
          description={t('projects.projectMilestones.phases.description')}
        />
        <DialogBody>
          {phases.length ? (
            <ol
              aria-label={t('projects.projectMilestones.phases.title')}
              className="m-0 flex list-none flex-col gap-1.5 p-0"
            >
              {phases.map((phase, index) => (
                <PhaseRow
                  key={`${phase.id}:${phase.name}`}
                  phase={phase}
                  first={index === 0}
                  last={index === phases.length - 1}
                  busy={busy}
                  confirming={confirming === phase.id}
                  taken={(value) => taken(value, phase.id)}
                  onRename={(value) => onRename(phase.id, value)}
                  onMove={(direction) => onMove(phase.id, direction)}
                  onAskDelete={() => setConfirming(phase.id)}
                  onCancelDelete={() => setConfirming(null)}
                  onDelete={() => {
                    setConfirming(null)
                    onDelete(phase.id)
                  }}
                />
              ))}
            </ol>
          ) : (
            <Muted>{t('projects.projectMilestones.phases.none')}</Muted>
          )}
          <FieldRow>
            <Field
              label={t('projects.projectMilestones.phases.new')}
              className="min-w-0 flex-1"
              error={
                name.trim() && taken(name)
                  ? t('projects.projectMilestones.phases.taken')
                  : undefined
              }
            >
              <Input
                value={name}
                placeholder={t(
                  'projects.projectMilestones.phases.newPlaceholder',
                )}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    add()
                  }
                }}
              />
            </Field>
            <Button
              icon="plus"
              disabled={busy || !name.trim() || taken(name)}
              onClick={add}
            >
              {t('projects.projectMilestones.phases.add')}
            </Button>
          </FieldRow>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="primary" />}>
            {t('common.actions.done')}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function PhaseRow({
  phase,
  first,
  last,
  busy,
  confirming,
  taken,
  onRename,
  onMove,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: {
  phase: PhaseItem
  first: boolean
  last: boolean
  busy: boolean
  confirming: boolean
  taken: (value: string) => boolean
  onRename: (name: string) => void
  onMove: (direction: -1 | 1) => void
  onAskDelete: () => void
  onCancelDelete: () => void
  onDelete: () => void
}) {
  const [value, setValue] = useState(phase.name)
  const clean = value.trim()
  const invalid = !clean || taken(clean)

  const commit = () => {
    if (clean === phase.name) return

    if (invalid) {
      setValue(phase.name)

      return
    }

    onRename(clean)
  }

  if (confirming)
    return (
      <Card
        render={<li />}
        tone="muted"
        padding="sm"
        className="flex flex-wrap items-center gap-2 text-body"
      >
        <span className="min-w-0 flex-1">
          {t('projects.projectMilestones.phases.deleteConfirm', {
            name: phase.name,
          })}
        </span>
        <Button size="sm" onClick={onCancelDelete}>
          {t('common.actions.cancel')}
        </Button>
        <Button size="sm" variant="danger" disabled={busy} onClick={onDelete}>
          {t('projects.projectMilestones.phases.delete')}
        </Button>
      </Card>
    )

  return (
    <li className="flex items-center gap-1.5">
      <Input
        aria-label={t('projects.projectMilestones.phases.nameOf', {
          name: phase.name,
        })}
        aria-invalid={clean !== phase.name && invalid ? true : undefined}
        className="min-w-0 flex-1"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          }

          if (e.key === 'Escape') setValue(phase.name)
        }}
      />
      <span className="num w-24 shrink-0 text-label text-fg-muted">
        {t('projects.projectMilestones.milestoneCount', {
          count: phase.milestoneCount,
        })}
      </span>
      <IconButton
        icon="arrowUp"
        label={t('projects.projectMilestones.phases.moveUp', {
          name: phase.name,
        })}
        disabled={busy || first}
        onClick={() => onMove(-1)}
      />
      <IconButton
        icon="arrowDown"
        label={t('projects.projectMilestones.phases.moveDown', {
          name: phase.name,
        })}
        disabled={busy || last}
        onClick={() => onMove(1)}
      />
      <IconButton
        icon="trash"
        label={t('projects.projectMilestones.phases.deleteOf', {
          name: phase.name,
        })}
        disabled={busy}
        onClick={onAskDelete}
      />
    </li>
  )
}

/** Save the project's plan as a milestone template. */
export function SaveAsTemplateDialog({
  defaultName,
  milestoneCount,
  phaseCount,
  busy,
  onClose,
  onSubmit,
}: {
  defaultName: string
  milestoneCount: number
  phaseCount: number
  busy: boolean
  onClose: () => void
  onSubmit: (input: { name: string; description: string }) => void
}) {
  const [name, setName] = useState(defaultName)
  const [description, setDescription] = useState('')

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="w-[min(520px,calc(100vw-32px))]">
        <DialogHeader
          title={t('projects.projectMilestones.saveTemplate.title')}
          description={t(
            'projects.projectMilestones.saveTemplate.description',
            {
              milestones: milestoneCount,
              phases: phaseCount,
            },
          )}
        />
        <DialogBody>
          <Field
            label={t('projects.projectMilestones.saveTemplate.name')}
            required
          >
            <Input
              autoFocus
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label={t('projects.projectMilestones.saveTemplate.about')}>
            <Input
              value={description}
              maxLength={2000}
              placeholder={t(
                'projects.projectMilestones.saveTemplate.aboutPlaceholder',
              )}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={busy || !name.trim()}
            onClick={() =>
              onSubmit({ name: name.trim(), description: description.trim() })
            }
          >
            {t('projects.projectMilestones.saveTemplate.action')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
