import * as React from 'react'
import { Link } from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { t } from '#/copy'
import { Button } from '#/components/ui/button'
import { Field, Input } from '#/components/ui/input'
import { toast } from '#/components/ui/sonner'
import { useInstruments } from '#/components/instruments/instruments-data'
import { NewRunDialog } from '#/components/plates/new-run-dialog'
import { guessStepDone } from '#/components/notebook/step-guess'
import { notebookDataClient, notebookQueryKeys } from '#/lib/notebook-data'
import { partQueryKeys } from '#/lib/experiment-parts'
import { addPlateRunToExperiment } from '#/lib/plate-experiment-run'
import { plateRunReference } from '#/lib/plate-runs'
import { refusalReason } from '#/lib/refusal-reason'
import { instrumentNamedBy } from '#/lib/step-status'
import type { StepProgress } from '#/lib/step-status'
import { stepTimerQueryKeys } from '#/lib/step-timers'

export function useRefreshSteps(recordId: string) {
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

/**
 * Ticks a step done, or opens it again. The change shows at once; if the
 * server refuses, it goes back and the reason is shown.
 */
export function useSetStepDone(recordId: string) {
  const refresh = useRefreshSteps(recordId)
  const queryClient = useQueryClient()

  return useMutation({
    // The number is read when the button is pressed: by the time the server
    // answers, the page has moved on to the next step.
    mutationFn: (input: { blockId: string; number: string; done: boolean }) =>
      notebookDataClient.rpc('set_step_done', {
        p_block_id: input.blockId,
        p_done: input.done,
      }),
    onMutate: async (input) => {
      await queryClient.cancelQueries({
        queryKey: notebookQueryKeys.blocks(recordId),
      })

      return guessStepDone(
        queryClient,
        notebookQueryKeys.blocks(recordId),
        input.blockId,
        input.done,
      )
    },
    onSuccess: (_data, { number, done }) => {
      void refresh()
      toast.success(
        done
          ? t('notebook.currentStep.stepDone', { number })
          : t('notebook.currentStep.stepReopened', { number }),
      )
    },
    onError: (error, input, guessed) => {
      guessed?.undo()
      toast.error(
        refusalReason(
          error,
          input.done
            ? t('notebook.currentStep.couldNotFinish')
            : t('notebook.currentStep.couldNotReopen'),
        ),
      )
    },
  })
}

/** What is typed for a step's new result, and saving it. */
export function useStepResultForm(
  recordId: string,
  step: StepProgress,
  onSaved: () => void,
) {
  const refresh = useRefreshSteps(recordId)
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
      await refresh()
      toast.success(t('notebook.currentStep.resultAdded'))
      onSaved()
    },
    onError: (error) =>
      toast.error(refusalReason(error, t('notebook.currentStep.couldNotAdd'))),
  })

  const ready = label.trim() !== '' && value.trim() !== ''

  return {
    label,
    setLabel,
    value,
    setValue,
    unit,
    setUnit,
    canSave: ready && !add.isPending,
    saving: add.isPending,
    onSubmit: (event: React.FormEvent) => {
      event.preventDefault()

      if (ready && !add.isPending) add.mutate()
    },
  }
}

export function StepResultFields({
  form,
}: {
  form: ReturnType<typeof useStepResultForm>
}) {
  return (
    <>
      <Field label={t('notebook.currentStep.whatLabel')} required>
        <Input
          autoFocus
          value={form.label}
          maxLength={200}
          onChange={(event) => form.setLabel(event.target.value)}
        />
      </Field>
      <div className="grid grid-cols-[1fr_7rem] gap-3">
        <Field label={t('notebook.currentStep.valueLabel')} required>
          <Input
            value={form.value}
            maxLength={200}
            onChange={(event) => form.setValue(event.target.value)}
          />
        </Field>
        <Field label={t('notebook.currentStep.unitLabel')}>
          <Input
            value={form.unit}
            maxLength={40}
            onChange={(event) => form.setUnit(event.target.value)}
          />
        </Field>
      </div>
    </>
  )
}

export function StepPlateDialog({
  recordId,
  step,
  onClose,
}: {
  recordId: string
  step: StepProgress
  onClose: () => void
}) {
  const refresh = useRefreshSteps(recordId)

  return (
    <NewRunDialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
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
  )
}

export function BookStepInstrument({
  recordId,
  step,
  short = false,
}: {
  recordId: string
  step: StepProgress

  /** Where three buttons share a phone's row, the verb alone. */
  short?: boolean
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
      {short
        ? t('notebook.stepList.book')
        : named
          ? t('notebook.currentStep.bookNamed', { name: named.name })
          : t('notebook.currentStep.bookInstrument')}
    </Button>
  )
}
