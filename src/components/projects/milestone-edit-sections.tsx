import { useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'

import { PickerSelect } from '#/components/record-picker/entity-picker'
import { Button } from '#/components/ui/button'
import {
  ConfirmDialog,
  ConfirmDialogAction,
  ConfirmDialogCancel,
  ConfirmDialogContent,
  ConfirmDialogDescription,
  ConfirmDialogFooter,
  ConfirmDialogHeader,
  ConfirmDialogTitle,
  ConfirmDialogTrigger,
} from '#/components/ui/confirm-dialog'
import { IconButton } from '#/components/ui/icon-button'
import { Field, Input } from '#/components/ui/input'
import { DateField } from '#/components/ui/date-field'
import { Muted } from '#/components/ui/layout'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import { useStudyTaskSaves } from '#/features/studies/study-task-instant'
import { formatDate } from '#/lib/format-date'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  assignTaskResource,
  createDependency,
  deleteDependency,
  deleteStudyTask,
  describePlannerError,
  fetchBookableResources,
  fetchStudyTaskResources,
  isLabStaff,
  setStudyTaskOwner,
  unassignTaskResource,
} from '#/lib/planner'
import type { StudyTask, StudyTaskDependency } from '#/lib/planner'
import { SectionHeading } from '#/components/ui/section-heading'

const failed = (what: string) => (error: Error) =>
  toast(what, { description: describePlannerError(error) })

/** The milestone's name, saved when the field loses focus or on Enter. */
export function MilestoneNameField({
  task,
  denied,
  onChanged,
}: {
  task: StudyTask
  denied: boolean
  onChanged: () => void
}) {
  const [name, setName] = useState(task.title)
  const [shown, setShown] = useState(task.title)

  if (shown !== task.title) {
    setShown(task.title)
    setName(task.title)
  }

  // The new name shows at once and saves behind. If the server refuses, the
  // old name comes back, the reason is shown and the typed name stays in the
  // box so it can be fixed.
  const saves = useStudyTaskSaves({
    onFailed: () => setName(typed.current),
    onSaved: () => {
      onChanged()
      toast(t('projects.projectMilestones.edit.renamed'))
    },
  })

  const typed = useRef(task.title)

  const save = () => {
    const next = name.trim()

    if (!next || next === task.title) {
      setName(task.title)

      return
    }

    typed.current = next
    void saves.rename.run({ taskId: task.id, title: next })
  }

  return (
    <Field label={t('projects.projectMilestones.edit.name')}>
      <Input
        aria-label={t('projects.projectMilestones.edit.nameOf', {
          title: task.title,
        })}
        value={name}
        maxLength={200}
        disabled={denied}
        onChange={(e) => setName(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.blur()
          }
        }}
      />
    </Field>
  )
}

/** Who owns the milestone: one workspace member, or nobody. */
export function MilestoneOwnerField({
  task,
  ownerId,
  members,
  denied,
  onChanged,
}: {
  task: StudyTask
  ownerId: string | null
  members: readonly {
    user_id: string
    name: string
    role?: string | null
    client_id?: string | null
  }[]
  denied: boolean
  onChanged: () => void
}) {
  const setOwner = useMutation({
    mutationFn: (userId: string | null) =>
      setStudyTaskOwner(notebookDataClient, { taskId: task.id, userId }),
    onSuccess: () => {
      onChanged()
      toast(t('projects.projectMilestones.edit.ownerSet'))
    },
    onError: failed(t('projects.projectMilestones.edit.ownerError')),
  })

  return (
    <Field label={t('projects.projectMilestones.columns.owner')}>
      <PickerSelect
        noun="person"
        aria-label={t('projects.projectMilestones.edit.ownerOf', {
          title: task.title,
        })}
        value={ownerId ?? ''}
        clearLabel={t('projects.projectMilestones.edit.nobody')}
        disabled={denied || setOwner.isPending}
        onChange={(id) => {
          const next = id || null

          if (next !== ownerId) setOwner.mutate(next)
        }}
        options={members.filter(isLabStaff).map((member) => ({
          id: member.user_id,
          label: member.name,
          icon: 'user',
        }))}
      />
    </Field>
  )
}

/** "Waits for" and "Needed for" links, each removable, with a way to add one. */
export function MilestoneLinks({
  task,
  milestones,
  dependencies,
  workspaceId,
  denied,
  onChanged,
}: {
  task: StudyTask
  milestones: readonly StudyTask[]
  dependencies: readonly StudyTaskDependency[]
  workspaceId: string
  denied: boolean
  onChanged: () => void
}) {
  const [adding, setAdding] = useState('')

  const titleOf = (id: string) =>
    milestones.find((item) => item.id === id)?.title ??
    t('projects.projectMilestones.anotherMilestone')

  const waitsFor = dependencies.filter((d) => d.successorId === task.id)
  const neededFor = dependencies.filter((d) => d.predecessorId === task.id)
  const linked = new Set(waitsFor.map((d) => d.predecessorId))

  const add = useMutation({
    mutationFn: (predecessorId: string) =>
      createDependency(notebookDataClient, {
        workspaceId,
        predecessorId,
        successorId: task.id,
      }),
    onSuccess: () => {
      setAdding('')
      onChanged()
      toast(t('projects.projectMilestones.edit.linkAdded'))
    },
    onError: failed(t('projects.projectMilestones.edit.linkError')),
  })

  const remove = useMutation({
    mutationFn: (id: string) => deleteDependency(notebookDataClient, id),
    onSuccess: () => {
      onChanged()
      toast(t('projects.projectMilestones.edit.linkRemoved'))
    },
    onError: failed(t('projects.projectMilestones.edit.linkError')),
  })

  const list = (
    items: readonly StudyTaskDependency[],
    other: (d: StudyTaskDependency) => string,
    label: (title: string) => string,
  ) => (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-body">
      {items.map((d) => (
        <li key={d.id} className="flex items-center justify-between gap-2">
          <span>{titleOf(other(d))}</span>
          {denied ? null : (
            <IconButton
              icon="x"
              label={label(titleOf(other(d)))}
              disabled={remove.isPending}
              onClick={() => remove.mutate(d.id)}
            />
          )}
        </li>
      ))}
    </ul>
  )

  const choices = milestones.filter(
    (item) => item.id !== task.id && !linked.has(item.id),
  )

  return (
    <div className="flex flex-col gap-2">
      <SectionHeading
        as="h3"
        level="small"
        className="font-medium text-fg-muted"
      >
        {t('projects.projectMilestones.dependsOn')}
      </SectionHeading>
      {waitsFor.length ? (
        list(
          waitsFor,
          (d) => d.predecessorId,
          (title) =>
            t('projects.projectMilestones.edit.stopWaiting', { title }),
        )
      ) : (
        <Muted>{t('projects.projectMilestones.noDependencies')}</Muted>
      )}
      {denied ? null : (
        <div className="flex items-center gap-1.5">
          <PickerSelect
            noun="milestone"
            size="sm"
            className="min-w-0 flex-1"
            aria-label={t('projects.projectMilestones.edit.waitsFor', {
              title: task.title,
            })}
            placeholder={t('projects.projectMilestones.edit.pickMilestone')}
            value={adding}
            disabled={choices.length === 0}
            onChange={(id) => setAdding(id)}
            options={choices.map((item) => ({
              id: item.id,
              label: item.title,
              icon: 'circleDashed',
              detail: item.dueAt ? formatDate(item.dueAt) : undefined,
            }))}
          />
          <Button
            size="sm"
            disabled={!adding || add.isPending}
            onClick={() => add.mutate(adding)}
          >
            {t('projects.projectMilestones.edit.addLink')}
          </Button>
        </div>
      )}
      <SectionHeading
        as="h3"
        level="small"
        className="font-medium text-fg-muted"
      >
        {t('projects.projectMilestones.neededFor')}
      </SectionHeading>
      {neededFor.length ? (
        list(
          neededFor,
          (d) => d.successorId,
          (title) =>
            t('projects.projectMilestones.edit.notNeededFor', { title }),
        )
      ) : (
        <Muted>{t('projects.projectMilestones.nothingDepends')}</Muted>
      )}
    </div>
  )
}

const dayOf = (iso: string | null) => (iso ? iso.slice(0, 10) : '')

const startOfDay = (day: string) => new Date(`${day}T00:00:00`).toISOString()

const endOfDay = (day: string) => new Date(`${day}T23:59:00`).toISOString()

/** Instruments and rooms booked for the milestone, with add and remove. */
export function MilestoneInstruments({
  task,
  workspaceId,
  denied,
  onChanged,
}: {
  task: StudyTask
  workspaceId: string
  denied: boolean
  onChanged: () => void
}) {
  const [resourceId, setResourceId] = useState('')
  const [from, setFrom] = useState(() => dayOf(task.dueAt))
  const [to, setTo] = useState(() => dayOf(task.dueAt))

  const bookings = useQuery({
    queryKey: ['ui-port', 'milestones', 'bookings', task.id],
    queryFn: () => fetchStudyTaskResources(notebookDataClient, task.id),
  })

  const resources = useQuery({
    queryKey: ['ui-port', 'milestones', 'bookable', workspaceId],
    queryFn: () => fetchBookableResources(notebookDataClient, workspaceId),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
  })

  const nameOf = (id: string) =>
    resources.data?.find((r) => r.id === id)?.name ??
    t('projects.projectMilestones.edit.anInstrument')

  const book = useMutation({
    mutationFn: () =>
      assignTaskResource(notebookDataClient, {
        workspaceId,
        taskId: task.id,
        calendarResourceId: resourceId,
        startsAt: startOfDay(from),
        endsAt: endOfDay(to),
      }),
    onSuccess: () => {
      setResourceId('')
      onChanged()
      toast(t('projects.projectMilestones.edit.booked'))
    },
    onError: failed(t('projects.projectMilestones.edit.bookError')),
  })

  const unbook = useMutation({
    mutationFn: (id: string) => unassignTaskResource(notebookDataClient, id),
    onSuccess: () => {
      onChanged()
      toast(t('projects.projectMilestones.edit.unbooked'))
    },
    onError: failed(t('projects.projectMilestones.edit.bookError')),
  })

  const datesOk = Boolean(from && to && from <= to)

  return (
    <div className="flex flex-col gap-2">
      <SectionHeading
        as="h3"
        level="small"
        className="font-medium text-fg-muted"
      >
        {t('projects.projectMilestones.edit.instruments')}
      </SectionHeading>
      {bookings.data?.length ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-body">
          {bookings.data.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-2">
              <span>
                {nameOf(b.calendarResourceId)}
                <span className="block text-label text-fg-muted">
                  {formatDate(b.startsAt)} – {formatDate(b.endsAt)}
                </span>
              </span>
              {denied ? null : (
                <IconButton
                  icon="x"
                  label={t('projects.projectMilestones.edit.unbook', {
                    name: nameOf(b.calendarResourceId),
                  })}
                  disabled={unbook.isPending}
                  onClick={() => unbook.mutate(b.id)}
                />
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Muted>{t('projects.projectMilestones.edit.noInstruments')}</Muted>
      )}
      {denied ? null : (
        <div className="flex flex-col gap-1.5">
          <PickerSelect
            noun="instrument"
            size="sm"
            aria-label={t('projects.projectMilestones.edit.bookFor', {
              title: task.title,
            })}
            placeholder={t('projects.projectMilestones.edit.pickInstrument')}
            value={resourceId}
            onChange={(id) => setResourceId(id)}
            options={(resources.data ?? []).map((r) => ({
              id: r.id,
              label: r.name,
              identifier: r.code ?? undefined,
              icon: 'cpu',
            }))}
          />
          <div className="flex items-end gap-1.5">
            <Field
              label={t('projects.projectMilestones.edit.from')}
              className="min-w-0 flex-1"
            >
              <DateField
                value={from || undefined}
                onChange={(day) => setFrom(day ?? '')}
                label={t('projects.projectMilestones.edit.from')}
                placeholder={t('common.actions.pickDate')}
              />
            </Field>
            <Field
              label={t('projects.projectMilestones.edit.to')}
              className="min-w-0 flex-1"
            >
              <DateField
                value={to || undefined}
                onChange={(day) => setTo(day ?? '')}
                label={t('projects.projectMilestones.edit.to')}
                placeholder={t('common.actions.pickDate')}
              />
            </Field>
            <Button
              size="sm"
              disabled={!resourceId || !datesOk || book.isPending}
              onClick={() => book.mutate()}
            >
              {t('projects.projectMilestones.edit.book')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Deletes the milestone after a confirmation. */
export function DeleteMilestoneButton({
  task,
  onDeleted,
}: {
  task: StudyTask
  onDeleted: () => void
}) {
  const remove = useMutation({
    mutationFn: () => deleteStudyTask(notebookDataClient, task.id),
    onSuccess: () => {
      toast(t('projects.projectMilestones.edit.deleted', { title: task.title }))
      onDeleted()
    },
    onError: failed(t('projects.projectMilestones.edit.deleteError')),
  })

  return (
    <ConfirmDialog>
      <ConfirmDialogTrigger>
        <Button size="sm" variant="danger" icon="trash">
          {t('projects.projectMilestones.edit.delete')}
        </Button>
      </ConfirmDialogTrigger>
      <ConfirmDialogContent>
        <ConfirmDialogHeader>
          <ConfirmDialogTitle>
            {t('projects.projectMilestones.edit.deleteConfirm', {
              title: task.title,
            })}
          </ConfirmDialogTitle>
          <ConfirmDialogDescription>
            {t('projects.projectMilestones.edit.deleteHint')}
          </ConfirmDialogDescription>
        </ConfirmDialogHeader>
        <ConfirmDialogFooter>
          <ConfirmDialogCancel>
            {t('common.actions.cancel')}
          </ConfirmDialogCancel>
          <ConfirmDialogAction
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            {t('projects.projectMilestones.edit.delete')}
          </ConfirmDialogAction>
        </ConfirmDialogFooter>
      </ConfirmDialogContent>
    </ConfirmDialog>
  )
}
