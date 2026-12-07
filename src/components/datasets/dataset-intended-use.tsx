import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import { Choice } from '#/components/ui/choice'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Field } from '#/components/ui/input'
import { Muted, Section } from '#/components/ui/layout'
import { RadioGroup } from '#/components/ui/radio-group'
import { toast } from '#/components/ui/sonner'
import { Textarea } from '#/components/inventory/list'
import { notebookDataClient } from '#/lib/notebook-data'
import { t } from '#/copy'

export const INTENDED_USES = [
  'exploratory_research',
  'controlled_development',
  'regulated_record',
] as const

export type IntendedUse = (typeof INTENDED_USES)[number]

const queryKey = (datasetId: string) =>
  ['ui-port', 'datasets', 'intended-use', datasetId] as const

function isIntendedUse(value: unknown): value is IntendedUse {
  return INTENDED_USES.some((use) => use === value)
}

export function intendedUseLabel(use: string | null | undefined): string {
  switch (use) {
    case 'controlled_development':
      return t('data.intendedUse.controlled.title')
    case 'regulated_record':
      return t('data.intendedUse.regulated.title')
    default:
      return t('data.intendedUse.exploratory.title')
  }
}

function intendedUseBody(use: IntendedUse): string {
  switch (use) {
    case 'controlled_development':
      return t('data.intendedUse.controlled.body')
    case 'regulated_record':
      return t('data.intendedUse.regulated.body')
    default:
      return t('data.intendedUse.exploratory.body')
  }
}

export function useDatasetIntendedUse(datasetId: string) {
  return useQuery({
    queryKey: queryKey(datasetId),
    queryFn: () =>
      notebookDataClient
        .list<{
          intended_use: string | null
        }>('datasets', `?id=eq.${datasetId}&select=intended_use`)
        .then((rows) => rows[0]?.intended_use ?? null),
    staleTime: 15_000,
  })
}

function ChangeDialog({
  datasetId,
  current,
  onClose,
}: {
  datasetId: string
  current: IntendedUse
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [use, setUse] = useState<IntendedUse>(current)
  const [reason, setReason] = useState('')

  const save = useMutation({
    mutationFn: () =>
      notebookDataClient.rpc('set_dataset_intended_use', {
        p_dataset_id: datasetId,
        p_intended_use: use,
        p_reason: reason.trim(),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKey(datasetId) })
      toast(t('data.intendedUse.saved', { use: intendedUseLabel(use) }))
      onClose()
    },
  })

  const canSave = use !== current && reason.trim().length > 0 && !save.isPending

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="w-[min(520px,calc(100vw-32px))]">
        <DialogHeader
          title={t('data.intendedUse.changeTitle')}
          description={t('data.intendedUse.changeDescription')}
        />
        <DialogBody>
          <form
            id="intended-use-form"
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault()

              if (canSave) save.mutate()
            }}
          >
            <RadioGroup
              aria-label={t('data.intendedUse.label')}
              value={use}
              onValueChange={(value) => {
                if (isIntendedUse(value)) setUse(value)
              }}
            >
              <Choice
                value="exploratory_research"
                title={t('data.intendedUse.exploratory.title')}
              >
                {t('data.intendedUse.exploratory.body')}
              </Choice>
              <Choice
                value="controlled_development"
                title={t('data.intendedUse.controlled.title')}
              >
                {t('data.intendedUse.controlled.body')}
              </Choice>
              <Choice
                value="regulated_record"
                title={t('data.intendedUse.regulated.title')}
              >
                {t('data.intendedUse.regulated.body')}
              </Choice>
            </RadioGroup>
            <Field label={t('data.intendedUse.reason')} required>
              <Textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
            {save.isError ? (
              <p role="alert" className="m-0 text-label text-danger-text">
                {save.error instanceof Error
                  ? save.error.message
                  : t('data.intendedUse.failed')}
              </p>
            ) : null}
          </form>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            type="submit"
            form="intended-use-form"
            variant="primary"
            disabled={!canSave}
          >
            {save.isPending
              ? t('common.states.saving')
              : t('data.intendedUse.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function DatasetIntendedUse({
  datasetId,
  canChange,
}: {
  datasetId: string
  canChange: boolean
}) {
  const use = useDatasetIntendedUse(datasetId)
  const [changing, setChanging] = useState(false)

  if (use.isLoading) return null

  const current = isIntendedUse(use.data) ? use.data : 'exploratory_research'

  return (
    <Section
      title={t('data.intendedUse.label')}
      action={
        canChange ? (
          <Button size="sm" onClick={() => setChanging(true)}>
            {t('data.intendedUse.change')}
          </Button>
        ) : undefined
      }
    >
      <p className="m-0 font-medium">{intendedUseLabel(current)}</p>
      <Muted>{intendedUseBody(current)}</Muted>
      {changing ? (
        <ChangeDialog
          datasetId={datasetId}
          current={current}
          onClose={() => setChanging(false)}
        />
      ) : null}
    </Section>
  )
}
