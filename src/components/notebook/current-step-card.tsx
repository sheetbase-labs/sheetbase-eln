import * as React from 'react'
import { Link } from '@tanstack/react-router'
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
import { Field, Input } from '#/components/ui/input'
import { toast } from '#/components/ui/sonner'
import { useInstruments } from '#/components/instruments/instruments-data'
import { useStepTimers } from '#/components/notebook/step-timer'
import { guessPartDone, guessStepDone } from '#/components/notebook/step-guess'
import {
  notebookBlockPayloadSchema,
  notebookDataClient,
  notebookQueryKeys,
} from '#/lib/notebook-data'
import { useRecordPartsProgress } from '#/components/notebook/use-record-parts'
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
import { currentStep, instrumentNamedBy, stepProgress } from '#/lib/step-status'
import type { StepBlockLike, StepProgress } from '#/lib/step-status'
import { NewRunDialog } from '#/components/plates/new-run-dialog'
import { addPlateRunToExperiment } from '#/lib/plate-experiment-run'
import { plateRunReference } from '#/lib/plate-runs'
import { platesLine } from '#/components/notebook/step-plates-line'
import { stepTimerQueryKeys } from '#/lib/step-timers'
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
  const timers = useStepTimers()

  const timerBlockIds = React.useMemo(
    () =>
      new Set(
        (timers.data ?? [])
          .filter((timer) => timer.itemId === null)
          .map((timer) => timer.blockId),
      ),
    [timers.data],
  )

  const partBlocks = React.useMemo(
    () =>
      blocks.map((block) => ({
        id: block.id,
        type: block.type,
        partId: block.partId,
        payload: notebookBlockPayloadSchema.safeParse(block.payload).data ?? {},
      })),
    [blocks],
  )

  const { parts } = useRecordPartsProgress(recordId, partBlocks)

  const signoffs = usePartSignoffs(
    recordId,
    parts.some((p) => p.requiresSignOff),
  )

  const steps = React.useMemo(
    () => stepProgress(blocks, timerBlockIds, parts),
    [blocks, timerBlockIds, parts],
  )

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
      ) : nowPart?.awaitingSignOff ? (
        <SignOffPartCard
          recordId={recordId}
          workspaceId={workspaceId}
          part={nowPart}
          next={
            parts.find((part) => part.number === nowPart.number + 1) ?? null
          }
          status={signoffs.find((row) => row.partId === nowPart.id)}
          canEdit={canEdit}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          submit={renderSubmit?.('secondary')}
        />
      ) : nowPart ? (
        <RunningPart
          recordId={recordId}
          part={nowPart}
          canEdit={canEdit}
          startedAt={startedAt}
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

function useRefreshSteps(recordId: string) {
  const queryClient = useQueryClient()

  return React.useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: notebookQueryKeys.blocks(recordId),
      }),
      queryClient.invalidateQueries({
        queryKey: partQueryKeys.forRecord(recordId),
      }),
      queryClient.invalidateQueries({ queryKey: stepTimerQueryKeys.all }),
    ])
  }, [queryClient, recordId])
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
  const refresh = useRefreshSteps(recordId)
  const queryClient = useQueryClient()
  const forwardVariant = useForwardVariant()
  const [adding, setAdding] = React.useState(false)
  const [addingPlate, setAddingPlate] = React.useState(false)

  // The step shows done at once; if the server refuses, it goes back and the
  // reason is shown.
  // The number is read when the button is pressed: by the time the server
  // answers, the card has moved on to the next step.
  const markDone = useMutation({
    mutationFn: (input: { blockId: string; number: string }) =>
      notebookDataClient.rpc('set_step_done', {
        p_block_id: input.blockId,
        p_done: true,
      }),
    onMutate: async (input) => {
      await queryClient.cancelQueries({
        queryKey: notebookQueryKeys.blocks(recordId),
      })

      return guessStepDone(
        queryClient,
        notebookQueryKeys.blocks(recordId),
        input.blockId,
        true,
      )
    },
    onSuccess: (_data, input) => {
      void refresh()
      toast.success(
        t('notebook.currentStep.stepDone', { number: input.number }),
      )
    },
    onError: (error, _input, guessed) => {
      guessed?.undo()
      toast.error(
        refusalReason(error, t('notebook.currentStep.couldNotFinish')),
      )
    },
  })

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
                  number: String(
                    step.partStepIndex ?? step.stepNumber ?? step.index,
                  ),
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
        <NewRunDialog
          open={addingPlate}
          onOpenChange={setAddingPlate}
          experimentId={recordId}
          chooseStep
          stepBlockId={step.blockId}
          onCreated={(run, stepBlockId) => {
            void addPlateRunToExperiment(notebookDataClient, {
              runId: run.id,
              recordId,
              stepBlockId,
            })
              .then(async (placed) => {
                await refresh()

                if (!placed.step) return
                const placedStep = placed.step
                const number = String(placedStep.step_number ?? step.index)

                toast(
                  t('features.plateRuns.step.added', {
                    reference: plateRunReference(run.number),
                    number,
                  }),
                  {
                    action: {
                      label: t('features.plateRuns.step.markDone'),
                      onClick: () =>
                        void notebookDataClient
                          .rpc('set_step_done', {
                            p_block_id: placedStep.block_id,
                            p_done: true,
                          })
                          .then(() => {
                            void refresh()
                            toast.success(
                              t('notebook.currentStep.stepDone', { number }),
                            )
                          })
                          .catch(() =>
                            toast.error(
                              t('features.plateRuns.step.couldNotFinish'),
                            ),
                          ),
                    },
                  },
                )
              })
              .catch(() => toast.error(t('features.plateRuns.tab.couldNotAdd')))
          }}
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
          className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-success text-success-text-foreground"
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

function BookStepInstrument({
  recordId,
  step,
}: {
  recordId: string
  step: StepProgress
}) {
  const instruments = useInstruments()

  const named = React.useMemo(() => {
    const list = (instruments.data ?? []).filter(
      (instrument) => !instrument.retiredAt && !instrument.outOfServiceAt,
    )

    return (
      list.find((instrument) => instrument.id === step.instrumentId) ??
      instrumentNamedBy(step.text, list)
    )
  }, [instruments.data, step.instrumentId, step.text])

  return (
    <Button
      variant="quiet"
      icon="calendar"
      nativeButton={false}
      render={
        <Link
          to="/schedule"
          search={{
            book: named?.id,
            experiment: recordId,
            returnTo: `/experiments/${encodeURIComponent(recordId)}`,
          }}
        />
      }
    >
      {named
        ? t('notebook.currentStep.bookNamed', { name: named.name })
        : t('notebook.currentStep.bookInstrument')}
    </Button>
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
  const refresh = useRefreshSteps(recordId)
  const queryClient = useQueryClient()
  const [label, setLabel] = React.useState('')
  const [value, setValue] = React.useState('')
  const [unit, setUnit] = React.useState('')

  const add = useMutation({
    mutationFn: () =>
      notebookDataClient.rpc('add_step_result', {
        p_block_id: step.blockId,
        p_label: label.trim(),
        p_value: value.trim(),
        p_unit: unit.trim() || null,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: notebookQueryKeys.blocks(recordId),
      })
      await refresh()
      toast.success(t('notebook.currentStep.resultAdded'))
      onClose()
    },
    onError: (error) =>
      toast.error(refusalReason(error, t('notebook.currentStep.couldNotAdd'))),
  })

  const ready = label.trim() !== '' && value.trim() !== ''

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
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault()

            if (ready && !add.isPending) add.mutate()
          }}
        >
          <DialogBody>
            <Field label={t('notebook.currentStep.whatLabel')} required>
              <Input
                autoFocus
                value={label}
                maxLength={200}
                onChange={(event) => setLabel(event.target.value)}
              />
            </Field>
            <div className="grid grid-cols-[1fr_7rem] gap-3">
              <Field label={t('notebook.currentStep.valueLabel')} required>
                <Input
                  value={value}
                  maxLength={200}
                  onChange={(event) => setValue(event.target.value)}
                />
              </Field>
              <Field label={t('notebook.currentStep.unitLabel')}>
                <Input
                  value={unit}
                  maxLength={40}
                  onChange={(event) => setUnit(event.target.value)}
                />
              </Field>
            </div>
            <p className="m-0 text-label text-fg-muted">
              {t('notebook.currentStep.addResultHint')}
            </p>
          </DialogBody>
          <DialogFooter>
            <Button type="button" onClick={onClose}>
              {t('common.actions.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={!ready || add.isPending}
            >
              {add.isPending
                ? t('notebook.currentStep.adding')
                : t('notebook.currentStep.add')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
