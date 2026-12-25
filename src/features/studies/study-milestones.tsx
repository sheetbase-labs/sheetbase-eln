import { useState } from 'react'

import { RegistryGrid, useRowFocus } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import {
  DeleteMilestoneButton,
  MilestoneLinks,
  MilestoneNameField,
  MilestoneOwnerField,
} from '#/components/projects/milestone-edit-sections'
import { MoveDateDialog } from '#/components/projects/milestone-move-dialog'
import {
  formatDay,
  milestoneStatus,
  relativeDay,
} from '#/components/projects/milestone-status'
import { MilestoneTimeline } from '#/components/projects/milestone-timeline'
import type {
  MilestoneScale,
  PlanDependency,
  PlanMilestone,
} from '#/components/projects/milestone-timeline-data'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { DateField } from '#/components/ui/date-field'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { EmptyState } from '#/components/ui/empty-state'
import { Field, Input } from '#/components/ui/input'
import { Muted } from '#/components/ui/layout'
import { LoadingBlock } from '#/components/ui/page-skeleton'
import { Status } from '#/components/ui/status'
import { t } from '#/copy'
import type { StudyTask } from '#/lib/planner'
import { cn } from '#/lib/utils'

import type { Study } from './study-data'
import { useStudyMilestonePlan } from './study-milestone-plan'
import type { StudyMilestonePlan } from './study-milestone-plan'

export function StudyMilestones({
  study,
  editable,
}: {
  study: Study
  editable: boolean
}) {
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)

  const plan = useStudyMilestonePlan(
    study,
    (task) => {
      setAddOpen(false)
      setPickedId(task.id)
    },
    () => setMoveOpen(false),
  )

  const { milestones } = plan

  const selected =
    milestones.find((item) => item.id === pickedId) ??
    milestones.find((item) => item.status !== 'completed') ??
    milestones.at(0)

  if (plan.tasks.isError)
    return (
      <div className="px-4 py-5 md:px-6">
        <Notice tone="bad" title={t('studies.milestones.loadError')} />
      </div>
    )

  if (plan.tasks.isLoading)
    return (
      <div className="px-4 py-5 md:px-6" aria-busy="true">
        <LoadingBlock label={t('projects.projectMilestones.loading')} />
      </div>
    )

  const readOnly = editable ? null : (
    <Notice tone="info">{t('studies.milestones.readOnly')}</Notice>
  )

  const addDialog = addOpen ? (
    <AddStudyMilestoneDialog
      busy={plan.add.isPending}
      onClose={() => setAddOpen(false)}
      onSubmit={(input) => plan.add.mutate(input)}
    />
  ) : null

  if (!selected)
    return (
      <div className="flex flex-col gap-3 px-4 py-5 md:px-6">
        {readOnly}
        <EmptyState
          icon="calendar"
          title={t('studies.milestones.empty.title')}
          description={t('studies.milestones.empty.body')}
          action={
            editable ? (
              <Button variant="primary" onClick={() => setAddOpen(true)}>
                {t('projects.projectMilestones.empty.add')}
              </Button>
            ) : undefined
          }
        />
        {addDialog}
      </div>
    )

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4 px-4 py-4 md:px-6">
      {readOnly}
      {plan.risks.isError ? (
        <Notice tone="warn">{t('studies.milestones.riskUnreadable')}</Notice>
      ) : null}
      <MilestoneOverview
        plan={plan}
        selectedId={selected.id}
        onSelect={setPickedId}
        actions={
          editable ? (
            <Button size="sm" onClick={() => setAddOpen(true)}>
              {t('projects.projectMilestones.addMilestone')}
            </Button>
          ) : null
        }
      />
      <MilestoneDetails
        plan={plan}
        selected={selected}
        workspaceId={study.workspaceId}
        editable={editable}
        onMove={() => setMoveOpen(true)}
        onDeleted={() => setPickedId(null)}
      />
      {addDialog}
      {moveOpen ? (
        <MoveDateDialog
          task={selected}
          onClose={() => setMoveOpen(false)}
          onSubmit={(input) =>
            plan.move.mutate({
              task: selected,
              dueAt: input.dueAt,
              reason: input.reason,
            })
          }
          busy={plan.move.isPending}
        />
      ) : null}
    </div>
  )
}

/** The timeline and the table under it: the same two views a project's plan has. */
function MilestoneOverview({
  plan,
  selectedId,
  onSelect,
  actions,
}: {
  plan: StudyMilestonePlan
  selectedId: string
  onSelect: (id: string | null) => void
  actions: React.ReactNode
}) {
  const [scale, setScale] = useState<MilestoneScale>('month')
  const rowFocus = useRowFocus(selectedId, onSelect)
  const columns = useMilestoneColumns(plan)

  const planMilestones: PlanMilestone[] = plan.milestones.map((task) => ({
    id: task.id,
    title: task.title,
    dueAt: task.dueAt,
    status: task.status,
    risk: plan.riskByTask.get(task.id)?.risk ?? 'unknown',
    clientVisible: false,
    workstreamId: null,
  }))

  const ids = new Set(plan.milestones.map((item) => item.id))

  const planDependencies: PlanDependency[] = plan.dependencies
    .filter((d) => ids.has(d.predecessorId) || ids.has(d.successorId))
    .map((d) => ({
      id: d.id,
      predecessorId: d.predecessorId,
      successorId: d.successorId,
    }))

  return (
    <>
      <MilestoneTimeline
        milestones={planMilestones}
        phases={[]}
        dependencies={planDependencies}
        scale={scale}
        onScaleChange={setScale}
        selectedId={selectedId}
        onSelect={onSelect}
        laneName={t('studies.tabs.milestones')}
        actions={actions}
      />
      <div className="overflow-x-auto rounded-md border border-border">
        <RegistryGrid
          label={t('studies.milestones.tableLabel')}
          rows={plan.milestones}
          columns={columns}
          getRowId={(task) => task.id}
          rowSelection={rowFocus.rowSelection}
          onRowSelectionChange={rowFocus.onRowSelectionChange}
          selectable={false}
        />
      </div>
    </>
  )
}

function useMilestoneColumns(
  plan: StudyMilestonePlan,
): RegistryColumn<StudyTask>[] {
  return [
    {
      id: 'milestone',
      header: t('projects.projectMilestones.columns.milestone'),
      cell: ({ row }) => (
        <span className="font-medium">{row.original.title}</span>
      ),
    },
    {
      id: 'due',
      header: t('projects.projectMilestones.columns.due'),
      cell: ({ row }) => {
        const risk = plan.riskByTask.get(row.original.id)

        return (
          <span
            className={cn(
              'text-fg-muted',
              risk?.risk === 'late' && 'text-danger-text',
            )}
          >
            {row.original.dueAt
              ? formatDay(row.original.dueAt, row.original.timezone)
              : '—'}
            {risk?.late && row.original.dueAt ? (
              <span className="block text-caption">
                {relativeDay(row.original.dueAt)}
              </span>
            ) : null}
          </span>
        )
      },
    },
    {
      id: 'owner',
      header: t('projects.projectMilestones.columns.owner'),
      cell: ({ row }) => (
        <span className="text-fg-muted">
          {plan.ownerOf(row.original.id)?.displayName ?? '—'}
        </span>
      ),
    },
    {
      id: 'status',
      header: t('projects.projectMilestones.columns.status'),
      cell: ({ row }) => {
        const status = milestoneStatus(row.original)

        return <Status tone={status.tone}>{status.label}</Status>
      },
    },
  ]
}

/** The picked milestone: rename, owner, move, mark done or reopen, what it waits for, delete. */
function MilestoneDetails({
  plan,
  selected,
  workspaceId,
  editable,
  onMove,
  onDeleted,
}: {
  plan: StudyMilestonePlan
  selected: StudyTask
  workspaceId: string
  editable: boolean
  onMove: () => void
  onDeleted: () => void
}) {
  const risk = plan.riskByTask.get(selected.id)
  const done = selected.status === 'completed'
  const status = milestoneStatus(selected)

  return (
    <aside
      aria-label={t('projects.projectMilestones.details', {
        title: selected.title,
      })}
      className="flex flex-col gap-4 border-t border-border pt-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Status tone={status.tone}>{status.label}</Status>
        {selected.dueAt ? (
          <Muted>
            {formatDay(selected.dueAt, selected.timezone)}
            {done ? '' : ` · ${relativeDay(selected.dueAt)}`}
          </Muted>
        ) : null}
      </div>
      {risk && !done && risk.risk !== 'on_track' ? (
        <Notice tone={risk.risk === 'late' ? 'bad' : 'warn'}>
          {risk.riskReason}
        </Notice>
      ) : null}
      <MilestoneNameField
        task={selected}
        denied={!editable}
        onChanged={plan.refresh}
      />
      <MilestoneOwnerField
        task={selected}
        ownerId={plan.ownerOf(selected.id)?.userId ?? null}
        members={plan.members}
        denied={!editable}
        onChanged={plan.refresh}
      />
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" disabled={!editable || done} onClick={onMove}>
          {t('projects.projectMilestones.moveDate.trigger')}
        </Button>
        <Button
          size="sm"
          variant={done ? 'secondary' : 'primary'}
          disabled={!editable || plan.setStatus.isPending}
          onClick={() => plan.setStatus.mutate({ task: selected, done: !done })}
        >
          {done
            ? t('studies.milestones.reopen')
            : t('projects.projectMilestones.markDone')}
        </Button>
      </div>
      <MilestoneLinks
        task={selected}
        milestones={plan.milestones}
        dependencies={plan.dependencies}
        workspaceId={workspaceId}
        denied={!editable}
        onChanged={plan.refresh}
      />
      {editable ? (
        <div>
          <DeleteMilestoneButton
            task={selected}
            onDeleted={() => {
              onDeleted()
              void plan.refresh()
            }}
          />
        </div>
      ) : null}
    </aside>
  )
}

function AddStudyMilestoneDialog({
  busy,
  onClose,
  onSubmit,
}: {
  busy: boolean
  onClose: () => void
  onSubmit: (input: { title: string; dueAt: string }) => void
}) {
  const [title, setTitle] = useState('')
  const [dueAt, setDueAt] = useState('')

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="w-[min(520px,calc(100vw-32px))]">
        <DialogHeader
          title={t('projects.projectMilestones.add.title')}
          description={t('studies.milestones.add.description')}
        />
        <DialogBody>
          <Field
            label={t('projects.projectMilestones.add.name')}
            required
            error={
              title.length > 0 && title.trim().length < 3
                ? t('projects.projectMilestones.add.nameError')
                : undefined
            }
          >
            <Input
              autoFocus
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t('studies.milestones.add.namePlaceholder')}
            />
          </Field>
          <Field label={t('projects.projectMilestones.add.dueDate')} required>
            <DateField
              value={dueAt || undefined}
              onChange={(day) => setDueAt(day ?? '')}
              label={t('projects.projectMilestones.add.dueDate')}
              placeholder={t('common.actions.pickDate')}
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={busy || title.trim().length < 3 || !dueAt}
            onClick={() => onSubmit({ title: title.trim(), dueAt })}
          >
            {t('projects.projectMilestones.addMilestone')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
