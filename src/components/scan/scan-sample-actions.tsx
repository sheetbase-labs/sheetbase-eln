import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import { toast } from '#/components/ui/sonner'
import { ReleaseChecksPanel } from '#/components/samples/release-checks-panel'
import { MoveSampleDialog } from '#/components/samples/move-dialog'
import { canWithdrawSample } from '#/components/samples/sample-state'
import { WithdrawDialog } from '#/components/samples/withdraw-dialog'
import {
  describeWithdrawError,
  formatQuantityAmount,
} from '#/components/samples/quantity-input'
import type { WithdrawDialogInput } from '#/components/samples/withdraw-dialog'
import {
  sampleListQueryKeys,
  storageLocationsQueryKey,
} from '#/components/samples/samples-data'
import type { DataClient } from '#/lib/data-client'
import { placeSample } from '#/lib/sample-placement'
import type { PlaceChoice } from '#/lib/storage-positions'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  describeSampleError,
  fetchSample,
  sampleQueryKeys,
  withdrawSample,
} from '#/lib/samples'
import { t } from '#/copy'
import { statusWord } from '#/lib/status-words'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'

export function ScanSampleActions({
  sampleId,
  returnTo,
  client = notebookDataClient,
  onChanged,
}: {
  sampleId: string

  returnTo: string
  client?: DataClient

  onChanged?: () => void
}) {
  const queryClient = useQueryClient()
  const [dialog, setDialog] = useState<'withdraw' | 'move' | null>(null)
  const key = sampleQueryKeys.detail(sampleId)

  const sample = useQuery({
    queryKey: key,
    queryFn: () => fetchSample(client, sampleId),
  })

  const record = sample.data

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: key })
    void queryClient.invalidateQueries({ queryKey: sampleListQueryKeys.page })
    void queryClient.invalidateQueries({ queryKey: storageLocationsQueryKey })
    onChanged?.()
  }

  const withdraw = useMutation({
    mutationFn: (input: WithdrawDialogInput) =>
      withdrawSample(client, {
        recordId: sampleId,
        quantity: input.quantity,
        unit: input.unit,
        purposeExperimentId: input.purposeExperimentId,
        notes: input.notes,
        newContainer: input.newContainer,
        expectedMetadataVersion: record!.metadataVersion,
      }),
    onSuccess: (result) => {
      refresh()
      toast(
        result.derivedSample
          ? t('library.scan.sampleActions.volumeWithdrawnAndContainerCreated')
          : t('library.scan.sampleActions.volumeWithdrawn'),
      )
      setDialog(null)
    },
    onError: (error) =>
      toast.error(describeWithdrawError(error, record?.quantityUnit ?? null)),
  })

  const move = useMutation({
    mutationFn: (choice: PlaceChoice) =>
      placeSample(client, {
        recordId: sampleId,
        choice,
        hasLocation: Boolean(record!.storageLocation),
        expectedMetadataVersion: record!.metadataVersion,
      }),
    onSuccess: () => {
      refresh()
      toast(t('library.scan.sampleActions.sampleMoved'))
      setDialog(null)
    },
    onError: (error) => toast.error(describeSampleError(error)),
  })

  if (sample.isPending) return null

  if (!record) {
    return (
      <p role="alert" className="m-0 text-label text-danger-text">
        {t('library.scan.sampleActions.thisSampleCouldNotBe')}
      </p>
    )
  }

  const quantity =
    record.quantity != null
      ? `${formatQuantityAmount(record.quantity)}${record.quantityUnit ? ` ${record.quantityUnit}` : ''}`
      : null

  const archived = Boolean(record.archivedAt)
  const withdrawable = !archived && canWithdrawSample(record.status)
  const movable = !archived && !['consumed', 'disposed'].includes(record.status)

  return (
    <>
      <p className="m-0 text-body" data-slot="scan-sample-facts">
        {[quantity, record.storageLocation].filter(Boolean).join(' · ') ||
          t('library.scan.sampleActions.noQuantityOrLocationRecorded')}
      </p>
      <div className="grid grid-cols-3 gap-2">
        <Button
          size="lg"
          disabled={!withdrawable}
          onClick={() => setDialog('withdraw')}
        >
          {t('library.scan.sampleActions.withdraw')}
        </Button>
        <Button size="lg" disabled={!movable} onClick={() => setDialog('move')}>
          {t('library.scan.sampleActions.move')}
        </Button>
        <Button
          size="lg"
          nativeButton={false}
          render={
            <Link to="/readings/new" search={{ sample: sampleId, returnTo }} />
          }
        >
          {t('library.scan.sampleActions.recordReading')}
        </Button>
      </div>
      {record.status === 'quarantined' && !archived ? (
        <Card
          render={<section />}
          tone="plain"
          aria-label={t('library.scan.sampleActions.releaseChecks')}
          className="flex flex-col gap-1.5"
        >
          <SectionHeading level="small">
            {t('library.scan.sampleActions.releaseChecks')}
          </SectionHeading>
          <ReleaseChecksPanel sampleId={sampleId} client={client} />
        </Card>
      ) : null}
      {!withdrawable && !archived ? (
        <p className="m-0 text-label text-fg-muted">
          {t('library.scan.sampleActions.withdrawIsUnavailableWhileThis', {
            status: statusWord(record.status).toLowerCase(),
          })}
        </p>
      ) : null}
      {dialog === 'withdraw' ? (
        <WithdrawDialog
          open
          onOpenChange={(open) => setDialog(open ? 'withdraw' : null)}
          sample={record}
          busy={withdraw.isPending}
          onSubmit={(input) => withdraw.mutate(input)}
        />
      ) : null}
      {dialog === 'move' ? (
        <MoveSampleDialog
          open
          onOpenChange={(open) => setDialog(open ? 'move' : null)}
          sample={record}
          busy={move.isPending}
          onSubmit={(choice) => move.mutate(choice)}
        />
      ) : null}
    </>
  )
}
