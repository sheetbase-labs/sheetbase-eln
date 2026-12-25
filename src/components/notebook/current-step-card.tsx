import * as React from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { t } from '#/copy'
import { Icon } from '#/components/icons'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { toast } from '#/components/ui/sonner'
import { guessPartDone } from '#/components/notebook/step-guess'
import {
  BookStepInstrument,
  StepPlateDialog,
  StepResultFields,
  useSetStepDone,
  useStepResultForm,
} from '#/components/notebook/step-actions'
import { useRecordSteps } from '#/components/notebook/use-record-steps'
import { notebookDataClient, notebookQueryKeys } from '#/lib/notebook-data'
import {
  SignOffPartCard,
  usePartSignoffs,
} from '#/components/notebook/part-signoff'
import {
  currentPart,
  daysSinceStart,
  formatPartDate,
  partDate,
  partQueryKeys,
  setPartDone,
} from '#/lib/experiment-parts'
import { refusalReason } from '#/lib/refusal-reason'
import type { PartProgress } from '#/lib/experiment-parts'
import { currentStep, stepNumberOf } from '#/lib/step-status'
import type { StepBlockLike, StepProgress } from '#/lib/step-status'
import { platesLine } from '#/components/notebook/step-plates-line'
import { ProgressRail } from '#/components/ui/progress-rail'
import { useRecordSubmitVariant } from '#/components/notebook/record-actions'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'

export function CurrentStepCard({
  recordId,
  blocks,
  canEdit,
  returned = false,
  renderSubmit,
  startedAt,
  workspaceId,
  currentUserId,
  currentUserName,
}: {
  recordId: string

  blocks: readonly StepBlockLike[]

  startedAt?: string

  canEdit: boolean

  returned?: boolean

  renderSubmit?: (variant: 'primary' | 'secondary') => React.ReactNode

  workspaceId?: string
  currentUserId?: string
  currentUserName?: string
}) {
  const { steps, parts, timerBlockIds } = useRecordSteps(recordId, blocks)

  if (steps.length === 0 && parts.length === 0) return null
  const current = currentStep(steps)
  const nowPart = currentPart(parts)

  return (
    <Card
      render={<section />}
      padding="lg"
      aria-label={t('notebook.currentStep.label')}
      data-testid="current-step-card"
      className="my-3 flex flex-col gap-3"
    >
      <ProgressRail
        segments={steps.map((step) => ({
          key: step.blockId,
          title: step.text,
          state:
            step.status === 'done' ? 'done' : step.current ? 'now' : 'todo',
        }))}
      />
      {current ? (
        <RunningStep
          recordId={recordId}
          step={current}
          total={steps.length}
          canEdit={canEdit}
          timerRunning={timerBlockIds.has(current.blockId)}
          submit={renderSubmit?.('secondary')}
          part={nowPart}
          startedAt={startedAt}
        />
      ) : nowPart ? (
        <PartStep
          recordId={recordId}
          part={nowPart}
          parts={parts}
          canEdit={canEdit}
          startedAt={startedAt}
          workspaceId={workspaceId}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          submit={renderSubmit?.('secondary')}
        />
      ) : (
        <AllDone
          total={steps.length}
          submit={renderSubmit?.('primary')}
          returned={returned}
        />
      )}
    </Card>
  )
}

/** What finishes the part a person is on once its steps are done. */
export function PartStep({
  recordId,
  part,
  parts,
  canEdit,
  startedAt,
  workspaceId,
  currentUserId,
  currentUserName,
  submit,
}: {
  recordId: string
  part: PartProgress
  parts: readonly PartProgress[]
  canEdit: boolean
  startedAt?: string
  workspaceId?: string
  currentUserId?: string
  currentUserName?: string
  submit?: React.ReactNode
}) {
  const signoffs = usePartSignoffs(
    recordId,
    parts.some((p) => p.requiresSignOff),
  )

  return part.awaitingSignOff ? (
    <SignOffPartCard
      recordId={recordId}
      workspaceId={workspaceId}
      part={part}
      next={parts.find((p) => p.number === part.number + 1) ?? null}
      status={signoffs.find((row) => row.partId === part.id)}
      canEdit={canEdit}
      currentUserId={currentUserId}
      currentUserName={currentUserName}
      submit={submit}
    />
  ) : (
    <RunningPart
      recordId={recordId}
      part={part}
      canEdit={canEdit}
      startedAt={startedAt}
      submit={submit}
    />
  )
}

function partLaterLine(
  part: PartProgress | null,
  startedAt: string | undefined,
): string | null {
  if (!part || !startedAt) return null

  if (daysSinceStart(startedAt) >= part.dayOffset) return null

  return t('notebook.parts.partOpensLater', {
    number: String(part.number),
    date: formatPartDate(partDate(startedAt, part.dayOffset)),
  })
}

/**
 * The card's own forward action is the one blue on the page, unless the header
 * already offers Submit as the next step (a regulated record cannot just be
 * marked done), in which case Submit keeps the blue.
 */
function useForwardVariant(): 'primary' | 'secondary' {
  return useRecordSubmitVariant() === 'primary' ? 'secondary' : 'primary'
}

function RunningPart({
  recordId,
  part,
  canEdit,
  startedAt,
  submit,
}: {
  recordId: string
  part: PartProgress
  canEdit: boolean
  startedAt?: string
  submit?: React.ReactNode
}) {
  const queryClient = useQueryClient()
  const forwardVariant = useForwardVariant()

  // The part shows done at once; if the server refuses, it goes back.
  const done = useMutation({
    mutationFn: () => setPartDone(notebookDataClient, part.id, true),
    onMutate: async () => {
      await queryClient.cancelQueries({
        queryKey: partQueryKeys.forRecord(recordId),
      })

      return guessPartDone(
        queryClient,
        partQueryKeys.forRecord(recordId),
        part.id,
        true,
      )
    },
    onSuccess: () => {
      toast.success(
        t('notebook.parts.partDone', { number: String(part.number) }),
      )
      void queryClient.invalidateQueries({
        queryKey: partQueryKeys.forRecord(recordId),
      })
      void queryClient.invalidateQueries({
        queryKey: notebookQueryKeys.blocks(recordId),
      })
    },
    onError: (error, _input, guessed) => {
      guessed?.undo()
      toast.error(refusalReason(error, t('notebook.parts.couldNotChange')))
    },
  })

  const later = partLaterLine(part, startedAt)

  return (
    <>
      <div className="flex flex-col gap-1">
        <SectionHeading className="leading-snug">{part.title}</SectionHeading>
        <p className="m-0 text-body text-fg-muted">
          {[
            t('notebook.parts.nowPartPosition', { part: String(part.number) }),
            later ?? t('notebook.parts.noSteps'),
          ].join(' · ')}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 max-md:[&>button]:flex-1">
        {canEdit ? (
          <Button
            variant={forwardVariant}
            icon="check"
            disabled={done.isPending}
            onClick={() => done.mutate()}
          >
            {t('notebook.parts.markPartDone')}
          </Button>
        ) : null}
        {submit ? (
          <span className="ml-auto max-md:w-full">{submit}</span>
        ) : null}
      </div>
    </>
  )
}

function RunningStep({
  recordId,
  step,
  total,
  canEdit,
  timerRunning,
  submit,
  part,
  startedAt,
}: {
  recordId: string
  step: StepProgress
  total: number
  canEdit: boolean
  timerRunning: boolean
  submit?: React.ReactNode
  part: PartProgress | null
  startedAt?: string
}) {
  const forwardVariant = useForwardVariant()
  const [adding, setAdding] = React.useState(false)
  const [addingPlate, setAddingPlate] = React.useState(false)

  const markDone = useSetStepDone(recordId)

  const position =
    step.partNumber != null &&
    step.partStepIndex != null &&
    step.partStepCount != null
      ? t('notebook.parts.nowPosition', {
          part: String(step.partNumber),
          number: String(step.partStepIndex),
          total: String(step.partStepCount),
        })
      : t('notebook.currentStep.position', {
          number: String(step.index),
          total: String(total),
        })

  const evidence = [
    position,
    stepEvidence(step, timerRunning),
    partLaterLine(part, startedAt),
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <>
      <div className="flex flex-col gap-1">
        <SectionHeading className="leading-snug">{step.text}</SectionHeading>
        <p className="m-0 text-body text-fg-muted">{evidence}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 max-md:[&>button]:flex-1">
        {canEdit ? (
          <>
            <Button onClick={() => setAdding(true)} icon="plus">
              {t('notebook.currentStep.addResult')}
            </Button>
            <Button onClick={() => setAddingPlate(true)} icon="grid">
              {t('features.plateRuns.step.addPlate')}
            </Button>
            <Button
              variant={forwardVariant}
              disabled={markDone.isPending}
              onClick={() =>
                markDone.mutate({
                  blockId: step.blockId,
                  number: stepNumberOf(step),
                  done: true,
                })
              }
              icon="check"
            >
              {t('notebook.currentStep.markDone')}
            </Button>
          </>
        ) : null}
        <BookStepInstrument recordId={recordId} step={step} />
        {submit ? (
          <span className="ml-auto max-md:w-full">{submit}</span>
        ) : null}
      </div>
      {addingPlate ? (
        <StepPlateDialog
          recordId={recordId}
          step={step}
          onClose={() => setAddingPlate(false)}
        />
      ) : null}
      {adding ? (
        <AddResultDialog
          recordId={recordId}
          step={step}
          onClose={() => setAdding(false)}
        />
      ) : null}
    </>
  )
}

function stepEvidence(step: StepProgress, timerRunning: boolean): string {
  const parts: string[] = []

  const state =
    step.status === 'in_progress'
      ? t('notebook.currentStep.inProgress')
      : t('notebook.currentStep.notStarted')

  if (!step.note?.toLowerCase().startsWith(state.toLowerCase()))
    parts.push(state)

  if (timerRunning) parts.push(t('notebook.currentStep.timerRunning'))

  if (step.results - step.plates > 0) {
    parts.push(
      t('notebook.currentStep.results', { count: step.results - step.plates }),
    )
  }

  if (step.plates > 0) parts.push(platesLine(step))

  if (step.note) parts.push(step.note.split('\n')[0].slice(0, 120))

  return parts.join(' · ')
}

function AllDone({
  total,
  submit,
  returned,
}: {
  total: number
  submit?: React.ReactNode
  returned: boolean
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-start gap-2.5">
        <span
          aria-hidden="true"
          className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-success text-success-foreground"
        >
          <Icon name="check" size={12} strokeWidth={3} />
        </span>
        <div className="min-w-0">
          <p className="m-0 text-body font-semibold text-fg">
            {t('notebook.currentStep.allDone', { total: String(total) })}
          </p>
          {submit ? (
            <p className="m-0 text-label text-fg-muted">
              {returned
                ? t('notebook.currentStep.allDoneReturned')
                : t('notebook.currentStep.allDoneHint')}
            </p>
          ) : null}
        </div>
      </div>
      {submit ? <span className="max-md:w-full">{submit}</span> : null}
    </div>
  )
}

function AddResultDialog({
  recordId,
  step,
  onClose,
}: {
  recordId: string
  step: StepProgress
  onClose: () => void
}) {
  const form = useStepResultForm(recordId, step, onClose)

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-w-md">
        <DialogHeader
          title={t('notebook.currentStep.addResultTitle')}
          description={t('notebook.currentStep.stepOf', {
            number: String(step.index),
            text: step.text.slice(0, 120),
          })}
        />
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={form.onSubmit}>
          <DialogBody>
            <StepResultFields form={form} />
            <p className="m-0 text-label text-fg-muted">
              {t('notebook.currentStep.addResultHint')}
            </p>
          </DialogBody>
          <DialogFooter>
            <Button type="button" onClick={onClose}>
              {t('common.actions.cancel')}
            </Button>
            <Button type="submit" variant="primary" disabled={!form.canSave}>
              {form.saving
                ? t('notebook.currentStep.adding')
                : t('notebook.currentStep.add')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
