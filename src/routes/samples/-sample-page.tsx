import { useEffect, useRef, useState } from 'react'
import { RecordUnavailable } from '#/components/ui/record-unavailable'
import {
  Link,
  Outlet,
  getRouteApi,
  linkOptions,
  useLocation,
  useNavigate,
} from '@tanstack/react-router'
import { useLinkedExperiments } from './$sampleId/-sample-usage-data'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { ShortOnPhone } from '#/components/ui/short-on-phone'
import { Button } from '#/components/ui/button'
import { TitleLoading } from '#/components/ui/title-loading'
import { DropdownMenuItem } from '#/components/ui/dropdown-menu'
import { useRecentViewTracking } from '#/lib/recents'
import { PageHeader, InspectorSection } from '#/components/ui/layout'
import { RecordPage } from '#/components/record-page/record-page'
import { RecordStateLine } from '#/components/record-page/record-state-line'
import { RecordSide } from '#/components/record-page/record-side-panel'
import { useRecordResults } from '#/lib/record-results'
import { Field, Input } from '#/components/ui/input'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { toast } from '#/components/ui/sonner'
import {
  sampleListQueryKeys,
  sampleStatus,
  storageLocationsQueryKey,
} from '#/components/samples/samples-data'
import { MoveSampleDialog } from '#/components/samples/move-dialog'
import { useLabelTemplateChoice } from '#/components/samples/use-label-template-choice'
import { SampleLabelCard } from '#/components/samples/sample-label-card'
import {
  PrintLabelButton,
  SampleLabelPrint,
} from '#/components/samples/sample-label-print'
import { SampleHoldMeter } from '#/components/samples/sample-hold-meter'
import {
  EditDetailsDialog,
  EditHoldDialog,
  ReceiveStockDialog,
} from '#/components/samples/sample-edit-dialogs'
import { AliquotDialog } from '#/components/samples/aliquot-dialog'
import type { AliquotDialogInput } from '#/components/samples/aliquot-dialog'
import { PoolDialog } from '#/components/samples/pool-dialog'
import type { PoolDialogInput } from '#/components/samples/pool-dialog'
import { ReleaseChecksPanel } from '#/components/samples/release-checks-panel'
import { SampleWorkflowPanel } from '#/components/samples/sample-workflow-panel'
import {
  canDisposeSample,
  canEditSample,
  canQuarantineSample,
  canReleaseSample,
  canWithdrawSample,
  describeSampleState,
  isTerminalSampleStatus,
  sampleStateKind,
} from '#/components/samples/sample-state'
import {
  aliquotSample,
  poolSamples,
  archiveSample,
  createSampleReservation,
  describeSampleError,
  disposeSample,
  editSample,
  fetchSampleDerivedSamples,
  fetchSampleParentIds,
  sampleParentsQueryKey,
  fetchSampleEvents,
  fetchSampleMeasurements,
  fetchSampleReservations,
  quarantineSample,
  receiveSample,
  releaseFailedChecks,
  releaseSample,
  restoreSample,
  sampleDerivedQueryKey,
  sampleQueryKeys,
  withdrawSample,
} from '#/lib/samples'
import type { SampleRecord } from '#/lib/samples'
import { placeInSequence, placeSample } from '#/lib/sample-placement'
import { describePlace, fetchSamplePosition } from '#/lib/storage-positions'
import type { PlaceChoice } from '#/lib/storage-positions'
import { canManageSettings } from '#/lib/settings-access'
import {
  ReserveDialog,
  WithdrawDialog,
} from '#/components/samples/withdraw-dialog'
import { SampleActionsProvider } from '#/components/samples/quantity-actions-provider'
import { describeWithdrawError } from '#/components/samples/quantity-input'
import { sampleEntity, sampleGuess } from '#/components/samples/sample-instant'
import { useInstantSave } from '#/lib/instant'
import type {
  ReserveDialogInput,
  WithdrawDialogInput,
} from '#/components/samples/withdraw-dialog'
import { notebookDataClient } from '#/lib/notebook-data'
import { DataClientError } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import { downloadLineageCsv } from '#/routes/samples/-lineage-csv'
import { SampleFieldsEditProvider } from '#/routes/samples/$sampleId/-sample-fields-edit'
import { SampleSideProperties } from '#/routes/samples/$sampleId/-sample-side-properties'
import { useSampleProject } from '#/routes/samples/$sampleId/-sample-details-data'
import { sampleFacts } from '#/routes/samples/-sample-facts'
import {
  sampleEventsQueryKey,
  sampleQueryKey,
} from '#/routes/samples/-sample-keys'
import { samplePath } from '#/lib/navigation'
import { useUserNames } from '#/lib/user-names'
import { rich, t } from '#/copy'

import { useSampleRecord } from '#/routes/samples/-sample-record'

// The sample page, loaded when a sample is opened so it stays out of the
// first visit (src/routes/samples/$sampleId.tsx).
const Route = getRouteApi('/samples/$sampleId')

type SampleDialog =
  | null
  | 'withdraw'
  | 'aliquot'
  | 'pool'
  | 'reserve'
  | 'move'
  | 'release'
  | 'quarantine'
  | 'dispose'
  | 'edit'
  | 'hold'
  | 'receive'
  | 'archive'
  | 'restore'

type EditSampleChange = {
  title?: string
  properties?: Parameters<typeof editSample>[1]['properties']
  tags?: string[]
  reason: string
}

// What each instant-save dialog sends, kept when the server refuses it so the
// dialog reopens with the same typing.
interface SampleDialogInputs {
  move: { choice: PlaceChoice; notes?: string }
  edit: EditSampleChange
  hold: EditSampleChange
  archive: { notes?: string }
  restore: { notes?: string }
  quarantine: { reason: string; notes?: string }
  dispose: { reason: string; notes?: string }
}

type SampleRetry = {
  [Name in keyof SampleDialogInputs]: {
    dialog: Name
    value: SampleDialogInputs[Name]
  }
}[keyof SampleDialogInputs]

function describeInstantSampleError(error: Error): string {
  return error instanceof DataClientError &&
    (error.code === 'stale_version' || error.code === 'SB001')
    ? t('library.samples.errors.changedWhileSaving')
    : describeSampleError(error)
}

// Typing from refused saves whose sample page was closed before the refusal
// came back, by sample. The page opens the dialog with it on the next visit.
const leftBehind = new Map<string, SampleRetry>()

// What was typed into a dialog before the server refused its save, shaped for
// each dialog's initial values.
function typedInputs(retry: SampleRetry | null, sample: SampleRecord) {
  const edit =
    retry?.dialog === 'edit' || retry?.dialog === 'hold'
      ? retry.value
      : undefined

  return {
    move: retry?.dialog === 'move' ? retry.value.choice : undefined,
    edit: edit && {
      title: edit.title ?? sample.title,
      notes: edit.properties?.notes ?? '',
      tags: edit.tags ?? sample.tags,
      reason: edit.reason,
    },
    hold: edit && {
      allowedUseExperimentIds: [],
      ...edit.properties,
      reason: edit.reason,
    },
    reason: (name: SampleRetry['dialog']) => {
      if (retry?.dialog !== name) return undefined

      return 'reason' in retry.value ? retry.value.reason : retry.value.notes
    },
  }
}

function useSamplePage(
  sampleId: string,
  client: DataClient = notebookDataClient,
  resolveUserNames?: (userIds: string[]) => Promise<Record<string, string>>,
) {
  const { context } = Route.useRouteContext()
  const canManageStorage = canManageSettings(context.workspace, 'storage')
  const queryClient = useQueryClient()
  const query = useSampleRecord(sampleId, client)
  const sample = query.data
  useRecentViewTracking('record', sample?.id, client)
  const labelChoice = useLabelTemplateChoice()

  // What was typed into a dialog whose save the server refused, including a
  // refusal that came back after the page was closed.
  const [retry, setRetry] = useState<SampleRetry | null>(
    () => leftBehind.get(sampleId) ?? null,
  )

  const [dialog, setDialog] = useState<SampleDialog>(retry?.dialog ?? null)
  const open = useRef(false)
  const navigate = useNavigate()

  useEffect(() => {
    open.current = true
    leftBehind.delete(sampleId)

    return () => {
      open.current = false
    }
  }, [sampleId])
  const [withdrawOpened, setWithdrawOpened] = useState(false)

  const { withdraw: openWithdraw } = Route.useSearch()

  if (openWithdraw && sample && !withdrawOpened) {
    setWithdrawOpened(true)

    if (canWithdrawSample(sample.status)) setDialog('withdraw')
  }

  const [releaseFailure, setReleaseFailure] = useState<string[] | null>(null)

  const events = useQuery({
    queryKey: sampleEventsQueryKey(sampleId),
    queryFn: () => fetchSampleEvents(client, sampleId),
  })

  const names = useUserNames(
    (events.data ?? []).map((event) => event.actorUserId ?? '').filter(Boolean),
    undefined,
    resolveUserNames,
  )

  const derivedSamples = useQuery({
    queryKey: sampleDerivedQueryKey(sampleId),
    queryFn: () => fetchSampleDerivedSamples(client, sampleId),
  })

  const parents = useQuery({
    queryKey: sampleParentsQueryKey(sampleId),
    queryFn: () => fetchSampleParentIds(client, sampleId),
  })

  const reservations = useQuery({
    queryKey: sampleQueryKeys.reservations(sampleId),
    queryFn: () => fetchSampleReservations(client, sampleId),
  })

  const measurements = useQuery({
    queryKey: ['ui-port', 'sample-measurements', sampleId],
    queryFn: () => fetchSampleMeasurements(client, sampleId),
  })

  const projectId = sample?.projectId ?? null

  const project = useSampleProject(projectId, client)

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: sampleQueryKey(sampleId) })
    void queryClient.invalidateQueries({
      queryKey: sampleEventsQueryKey(sampleId),
    })
    void queryClient.invalidateQueries({
      queryKey: sampleQueryKeys.balances(sampleId),
    })
    void queryClient.invalidateQueries({
      queryKey: sampleQueryKeys.reservations(sampleId),
    })
    void queryClient.invalidateQueries({
      queryKey: sampleQueryKeys.releaseChecks(sampleId),
    })
  }

  const onError = (error: Error) => {
    toast.error(describeSampleError(error))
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
        expectedMetadataVersion: sample!.metadataVersion,
      }),
    onSuccess: (result) => {
      invalidate()
      toast(
        result.derivedSample
          ? t('library.samples.record.volumeWithdrawnAndContainerCreated')
          : t('library.samples.record.volumeWithdrawn'),
      )
      setDialog(null)
    },
    onError: (error) =>
      toast.error(describeWithdrawError(error, sample?.quantityUnit ?? null)),
  })

  const aliquot = useMutation({
    mutationFn: async (input: AliquotDialogInput) => {
      const result = await aliquotSample(client, {
        recordId: sampleId,
        count: input.count,
        quantityEach: input.quantityEach,
        purposeExperimentId: input.purposeExperimentId,
        unit: input.unit,
        newContainer: input.newContainer,
        expectedMetadataVersion: sample!.metadataVersion,
      })

      const start = input.place
        ? {
            boxId: input.place.box.id,
            startPositionId: input.place.position.id,
          }
        : input.newContainer.storageLocation
          ? null
          : await fetchSamplePosition(client, sampleId).then((held) =>
              held ? { boxId: held.boxId } : null,
            )

      if (start) {
        await placeInSequence(client, result.derivedSamples, start)
      }

      return result
    },
    onSuccess: (result) => {
      invalidate()
      void queryClient.invalidateQueries({
        queryKey: sampleDerivedQueryKey(sampleId),
      })
      void queryClient.invalidateQueries({ queryKey: sampleListQueryKeys.page })
      void queryClient.invalidateQueries({
        queryKey: storageLocationsQueryKey,
      })
      toast(
        t('library.samples.record.tubesMade', {
          count: result.derivedSamples.length,
        }),
      )
    },
  })

  const pool = useMutation({
    mutationFn: async (input: PoolDialogInput) => {
      const result = await poolSamples(client, {
        sources: input.sources,
        purposeExperimentId: input.purposeExperimentId,
        unit: input.unit,
        newContainer: input.newContainer,
      })

      if (input.place) {
        await placeInSequence(client, [result.pool], {
          boxId: input.place.box.id,
          startPositionId: input.place.position.id,
        })
      }

      return result
    },
    onSuccess: (result) => {
      invalidate()

      for (const source of result.sources) {
        void queryClient.invalidateQueries({
          queryKey: sampleQueryKey(source.id),
        })
        void queryClient.invalidateQueries({
          queryKey: sampleEventsQueryKey(source.id),
        })
      }

      void queryClient.invalidateQueries({
        queryKey: sampleDerivedQueryKey(sampleId),
      })
      void queryClient.invalidateQueries({ queryKey: sampleListQueryKeys.page })
      void queryClient.invalidateQueries({
        queryKey: storageLocationsQueryKey,
      })
      toast(
        t('library.samples.record.poolMade', {
          count: result.sources.length,
          identifier: result.pool.identifier,
        }),
      )
    },
  })

  const reserve = useMutation({
    mutationFn: (input: ReserveDialogInput) =>
      createSampleReservation(client, {
        recordId: sampleId,
        experimentId: input.experimentId,
        quantity: input.quantity,
        unit: input.unit,
        planned: input.planned,
        notes: input.notes,
      }),
    onSuccess: () => {
      invalidate()
      toast(t('library.samples.record.volumeReserved'))
      setDialog(null)
    },
    onError: (error) =>
      toast.error(describeWithdrawError(error, sample?.quantityUnit ?? null)),
  })

  // Instant saves: the change shows at once and the save runs behind it.
  // When the server refuses, the change is taken back, the reason shown and
  // the dialog reopened with what was typed (`retry`).
  const instant = <Name extends keyof SampleDialogInputs, TResult>(
    dialogName: Name,
    options: {
      apply: (draft: SampleRecord, input: SampleDialogInputs[Name]) => void
      save: (
        input: SampleDialogInputs[Name],
        confirmed: SampleRecord,
      ) => Promise<TResult>
      row?: (result: TResult) => SampleRecord | null
      onSaved?: (result: TResult, input: SampleDialogInputs[Name]) => void
    },
  ) => ({
    key: () => sampleId,
    describeError: describeInstantSampleError,
    invalidates: () => [
      sampleEventsQueryKey(sampleId),
      sampleQueryKeys.releaseChecks(sampleId),
      sampleListQueryKeys.page,
    ],
    refetch: () =>
      queryClient.invalidateQueries({ queryKey: sampleQueryKey(sampleId) }),
    // A page closed before the refusal came back can't reopen its dialog,
    // so the reason offers to open the sample, where the typing waits.
    report: (message: string) =>
      open.current
        ? toast.error(message)
        : toast.error(message, {
            action: {
              label: t('library.samples.errors.openToTryAgain'),
              onClick: () =>
                void navigate({
                  to: '/samples/$sampleId',
                  params: { sampleId },
                }),
            },
          }),
    onFailed: (_error: Error, input: SampleDialogInputs[Name]) => {
      // SAFETY: `Name` and `input` come from the same instant() call, so the
      // pair matches one member of SampleRetry.
      const typed = { dialog: dialogName, value: input } as SampleRetry

      if (!open.current) leftBehind.set(sampleId, typed)

      setRetry(typed)
      setDialog(dialogName)
    },
    ...options,
  })

  const asDialogAction = <TInput,>(save: {
    run: (input: TInput) => Promise<void>
  }) => ({
    isPending: false,
    mutate: (input: TInput) => {
      setRetry(null)
      setDialog(null)
      void save.run(input)
    },
  })

  const move = asDialogAction(
    useInstantSave(
      sampleEntity,
      instant<'move', number>('move', {
        apply: (draft, input) =>
          sampleGuess.move(draft, describePlace(input.choice)),
        save: (input, confirmed) =>
          placeSample(client, {
            recordId: sampleId,
            choice: input.choice,
            hasLocation: Boolean(confirmed.storageLocation),
            expectedMetadataVersion: confirmed.metadataVersion,
            notes: input.notes,
          }),
        onSaved: () =>
          void queryClient.invalidateQueries({
            queryKey: storageLocationsQueryKey,
          }),
      }),
    ),
  )

  const release = useMutation({
    mutationFn: (input: { notes?: string }) =>
      releaseSample(client, {
        recordId: sampleId,
        expectedMetadataVersion: sample!.metadataVersion,
        notes: input.notes,
      }),
    onSuccess: () => {
      invalidate()
      toast(t('library.samples.record.sampleReleased'))
      setReleaseFailure(null)
      setDialog(null)
    },
    onError: (error) => {
      const failed = releaseFailedChecks(error)

      if (failed) setReleaseFailure(failed)
      else onError(error)
    },
  })

  const editOptions = (dialogName: 'edit' | 'hold') =>
    instant<'edit' | 'hold', SampleRecord>(dialogName, {
      apply: sampleGuess.edit,
      save: (input, confirmed) =>
        editSample(client, {
          recordId: sampleId,
          expectedMetadataVersion: confirmed.metadataVersion,
          title: input.title,
          properties: input.properties,
          tags: input.tags,
          notes: input.reason,
        }),
      row: (saved) => saved,
    })

  const edit = asDialogAction(useInstantSave(sampleEntity, editOptions('edit')))
  const hold = asDialogAction(useInstantSave(sampleEntity, editOptions('hold')))

  const receive = useMutation({
    mutationFn: async (input: {
      quantity: number
      place?: PlaceChoice
      notes?: string
    }) => {
      const received = await receiveSample(client, {
        recordId: sampleId,
        quantity: input.quantity,
        unit: sample?.quantityUnit ?? undefined,
        location:
          input.place?.kind === 'text' ? input.place.text.trim() : undefined,
        notes: input.notes,
        expectedMetadataVersion: sample!.metadataVersion,
      })

      if (input.place?.kind === 'position') {
        await placeSample(client, {
          recordId: sampleId,
          choice: input.place,
          hasLocation: Boolean(received.storageLocation),
          expectedMetadataVersion: received.metadataVersion,
          notes: input.notes,
        })
      }
    },
    onSuccess: () => {
      invalidate()
      toast(t('library.samples.record.stockReceived'))
      setDialog(null)
    },
    onError,
  })

  const restoreSave = useInstantSave(
    sampleEntity,
    instant<'restore', SampleRecord>('restore', {
      apply: sampleGuess.restore,
      save: (input, confirmed) =>
        restoreSample(client, {
          recordId: sampleId,
          expectedMetadataVersion: confirmed.metadataVersion,
          notes: input.notes,
        }),
      row: (saved) => saved,
    }),
  )

  const archive = asDialogAction(
    useInstantSave(
      sampleEntity,
      instant<'archive', SampleRecord>('archive', {
        apply: sampleGuess.archive,
        save: (input, confirmed) =>
          archiveSample(client, {
            recordId: sampleId,
            expectedMetadataVersion: confirmed.metadataVersion,
            notes: input.notes,
          }),
        row: (saved) => saved,
        // Undo is a restore through the same path, so it shows at once too
        // and queues behind the archive if that is still saving.
        onSaved: () =>
          toast(t('library.samples.record.sampleArchived'), {
            action: {
              label: t('common.actions.undo'),
              onClick: () => restoreSave.run({}),
            },
          }),
      }),
    ),
  )

  const restore = asDialogAction(restoreSave)

  const quarantine = asDialogAction(
    useInstantSave(
      sampleEntity,
      instant<'quarantine', SampleRecord>('quarantine', {
        apply: (draft, input) => sampleGuess.quarantine(draft, input.reason),
        save: (input, confirmed) =>
          quarantineSample(client, {
            recordId: sampleId,
            expectedMetadataVersion: confirmed.metadataVersion,
            reason: input.reason,
            notes: input.notes,
          }),
        row: (saved) => saved,
      }),
    ),
  )

  const dispose = asDialogAction(
    useInstantSave(
      sampleEntity,
      instant<'dispose', SampleRecord>('dispose', {
        apply: (draft, input) => sampleGuess.dispose(draft, input.reason),
        save: (input, confirmed) =>
          disposeSample(client, {
            recordId: sampleId,
            expectedMetadataVersion: confirmed.metadataVersion,
            reason: input.reason,
            notes: input.notes,
          }),
        row: (saved) => saved,
      }),
    ),
  )

  return {
    sampleId,
    client,
    context,
    canManageStorage,
    queryClient,
    query,
    sample,
    labelChoice,
    dialog,
    setDialog,
    retry,
    releaseFailure,
    setReleaseFailure,
    events,
    names,
    derivedSamples,
    parents,
    reservations,
    measurements,
    projectId,
    project,
    invalidate,
    withdraw,
    aliquot,
    pool,
    reserve,
    move,
    release,
    edit,
    hold,
    receive,
    archive,
    restore,
    quarantine,
    dispose,
  }
}

type SamplePage = ReturnType<typeof useSamplePage>

function samplePageFlags(page: SamplePage, sample: SampleRecord) {
  const { context, measurements, events, reservations, derivedSamples } = page

  const status = sampleStatus(
    sample.status,
    sample.releasedAt,
    sample.storageLocation,
  )

  const params = { sampleId: sample.id }
  const role = context.workspace?.role
  const state = sampleStateKind(sample)
  const terminal = isTerminalSampleStatus(sample.status)
  const withdrawable = canWithdrawSample(sample.status)

  const noVolume = sample.quantity == null || Number(sample.quantity) <= 0
  const placed = Boolean(sample.storageLocation)

  const hasReading = (measurements.data?.length ?? 0) > 0
  const awaitingReading = status.tone === 'progress' && !hasReading
  const allowRelease = canReleaseSample(role)
  const allowQuarantine = canQuarantineSample(role)
  const allowDispose = canDisposeSample(role)
  const allowEdit = canEditSample(role)
  const archived = Boolean(sample.archivedAt)

  const showRelease =
    (state === 'quarantined' ||
      state === 'hold_exceeded' ||
      state === 'expired') &&
    allowRelease

  const showDispose =
    (state === 'hold_exceeded' || state === 'expired') && allowDispose

  const usageCount =
    (events.data ?? []).filter((event) => event.operation === 'consume')
      .length +
    (reservations.data ?? []).filter((row) => row.state !== 'cancelled').length

  const exportLineage = () => {
    try {
      const wrote = downloadLineageCsv(
        sample.identifier,
        (derivedSamples.data ?? []).map((row) => ({
          identifier: row.identifier,
          title: row.title,
          relation: row.relation,
          status: row.status ? sampleStatus(row.status).label : null,
        })),
      )

      if (!wrote) toast(t('library.samples.record.nothingToExportThisSample'))
    } catch (error) {
      toast.error(t('library.samples.record.couldNotExportLineage'), {
        description:
          error instanceof Error
            ? error.message
            : t('library.samples.record.theDownloadFailed'),
      })
    }
  }

  return {
    status,
    params,
    role,
    state,
    terminal,
    withdrawable,
    noVolume,
    placed,
    hasReading,
    awaitingReading,
    allowRelease,
    allowQuarantine,
    allowDispose,
    allowEdit,
    archived,
    showRelease,
    showDispose,
    usageCount,
    exportLineage,
  }
}

type SampleMainAction =
  | 'restore'
  | 'export'
  | 'release'
  | 'withdraw'
  | 'place'
  | 'receive'
  | 'reading'

function sampleMainAction(
  flags: ReturnType<typeof samplePageFlags>,
): SampleMainAction | null {
  if (flags.archived) return flags.allowEdit ? 'restore' : null

  if (flags.terminal) return 'export'

  if (flags.showRelease) return 'release'

  if (flags.withdrawable && flags.noVolume && !flags.awaitingReading) {
    if (!flags.placed) return 'place'

    if (flags.allowEdit) return 'receive'
  }

  return flags.withdrawable && !flags.awaitingReading ? 'withdraw' : 'reading'
}

function readingLink(sample: SampleRecord) {
  return (
    <Link
      to="/readings/new"
      search={{ sample: sample.id, returnTo: samplePath(sample.id) }}
    />
  )
}

function SampleActions({
  sample,
  flags,
  onDialog,
}: {
  sample: SampleRecord
  flags: ReturnType<typeof samplePageFlags>
  onDialog: (dialog: SampleDialog) => void
}) {
  const main = sampleMainAction(flags)
  const spec = main ? mainActionSpec(main, sample, flags, onDialog) : null

  return (
    <>
      {spec ? (
        <Button
          variant={spec.variant}
          aria-label={spec.label}
          onClick={spec.onClick}
          nativeButton={spec.render ? false : undefined}
          render={spec.render}
        >
          <ShortOnPhone short={spec.short} full={spec.label} />
        </Button>
      ) : null}
    </>
  )
}

interface SampleMainActionSpec {
  label: string
  short: string
  variant: 'primary' | 'secondary'
  onClick?: () => void
  render?: React.ReactElement
}

function mainActionSpec(
  main: SampleMainAction,
  sample: SampleRecord,
  flags: ReturnType<typeof samplePageFlags>,
  onDialog: (dialog: SampleDialog) => void,
): SampleMainActionSpec {
  switch (main) {
    case 'restore':
      return {
        label: t('library.samples.record.restoreSample'),
        short: t('library.samples.record.short.restore'),
        variant: 'primary',
        onClick: () => onDialog('restore'),
      }
    case 'export':
      return {
        label: t('library.samples.record.exportLineage'),
        short: t('library.samples.record.short.export'),
        variant: 'secondary',
        onClick: flags.exportLineage,
      }
    case 'release':
      return {
        label:
          flags.state === 'quarantined'
            ? t('library.samples.record.release')
            : t('library.samples.record.reQualify'),
        short:
          flags.state === 'quarantined'
            ? t('library.samples.record.short.release')
            : t('library.samples.record.short.reQualify'),
        variant: 'primary',
        onClick: () => onDialog('release'),
      }
    case 'withdraw':
      return {
        label: t('library.samples.record.withdrawVolume'),
        short: t('library.samples.record.short.withdraw'),
        variant: 'primary',
        onClick: () => onDialog('withdraw'),
      }
    case 'place':
      return {
        label: t('library.samples.record.placeInStorage'),
        short: t('library.samples.record.short.place'),
        variant: 'primary',
        onClick: () => onDialog('move'),
      }
    case 'receive':
      return {
        label: t('library.samples.record.receiveStock'),
        short: t('library.samples.record.short.receive'),
        variant: 'primary',
        onClick: () => onDialog('receive'),
      }
    case 'reading':
      return {
        label: t('library.samples.record.recordReading'),
        short: t('library.samples.record.short.record'),
        variant: 'primary',
        render: readingLink(sample),
      }
  }
}

function SampleMoreItems({
  page,
  sample,
  flags,
  onDialog,
}: {
  page: SamplePage
  sample: SampleRecord
  flags: ReturnType<typeof samplePageFlags>
  onDialog: (dialog: SampleDialog) => void
}) {
  const { project } = page
  const { allowEdit, allowQuarantine, showDispose, withdrawable } = flags
  const main = sampleMainAction(flags)

  return (
    <>
      {main === 'reading' ? null : (
        <DropdownMenuItem render={readingLink(sample)}>
          {t('library.samples.record.recordReading')}
        </DropdownMenuItem>
      )}
      {withdrawable && main !== 'withdraw' ? (
        <DropdownMenuItem onClick={() => onDialog('withdraw')}>
          {t('library.samples.record.withdrawVolume')}
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuItem
        render={
          <Link
            to="/experiments/new"
            search={{ project: project.data?.id, sample: sample.id }}
          />
        }
      >
        {t('library.samples.record.newExperiment')}
      </DropdownMenuItem>
      {main === 'place' ? null : (
        <DropdownMenuItem onClick={() => onDialog('move')}>
          {t('library.samples.record.move')}
        </DropdownMenuItem>
      )}
      {withdrawable ? (
        <DropdownMenuItem onClick={() => onDialog('aliquot')}>
          {t('library.samples.record.aliquot')}
        </DropdownMenuItem>
      ) : null}
      {withdrawable ? (
        <DropdownMenuItem onClick={() => onDialog('pool')}>
          {t('library.samples.record.pool')}
        </DropdownMenuItem>
      ) : null}
      {allowEdit ? (
        <>
          <DropdownMenuItem onClick={() => onDialog('edit')}>
            {t('library.samples.record.editDetails')}
          </DropdownMenuItem>
          {main === 'receive' ? null : (
            <DropdownMenuItem onClick={() => onDialog('receive')}>
              {t('library.samples.record.receiveStock')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => onDialog('archive')}>
            {t('library.samples.record.archive')}
          </DropdownMenuItem>
        </>
      ) : null}
      {allowQuarantine && sample.status !== 'quarantined' && !showDispose ? (
        <DropdownMenuItem danger onClick={() => onDialog('quarantine')}>
          {t('library.samples.record.quarantine')}
        </DropdownMenuItem>
      ) : null}
    </>
  )
}

function SampleBannerAction({
  page,
  flags,
}: {
  page: SamplePage
  flags: ReturnType<typeof samplePageFlags>
}) {
  const { setDialog } = page
  const { state, params, allowEdit, showDispose } = flags

  return state === 'quarantined' ? (
    <Button
      size="sm"
      nativeButton={false}
      render={<Link to="/samples/$sampleId/measurements" params={params} />}
    >
      {t('library.samples.record.viewReleaseBasis')}
    </Button>
  ) : state === 'hold_exceeded' || state === 'expired' ? (
    <span className="flex gap-2">
      {allowEdit ? (
        <Button size="sm" onClick={() => setDialog('hold')}>
          {t('library.samples.record.extendHold')}
        </Button>
      ) : null}
      {showDispose ? (
        <Button size="sm" onClick={() => setDialog('dispose')}>
          {t('library.samples.record.recordDisposal')}
        </Button>
      ) : null}
    </span>
  ) : undefined
}

export function SampleLayout({
  client,
  resolveUserNames,
}: {
  client?: DataClient
  resolveUserNames?: (userIds: string[]) => Promise<Record<string, string>>
} = {}) {
  const { sampleId } = Route.useParams()
  const page = useSamplePage(sampleId, client, resolveUserNames)
  const { sample, query } = page

  if (!sample) {
    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader
          trail={[
            {
              label: t('library.samples.record.samples'),
              link: { to: '/samples' },
            },
          ]}
          title={
            query.isLoading ? (
              <TitleLoading label={t('library.samples.record.loadingSample')} />
            ) : (
              t('library.samples.record.sampleNotFound')
            )
          }
        />
        <RecordUnavailable
          query={query}
          what={t('settings.uiKit.recordUnavailable.sample')}
          back={{
            to: '/samples',
            label: t('settings.uiKit.recordUnavailable.backToSamples'),
          }}
        />
      </div>
    )
  }

  return <SampleRecordPage page={page} sample={sample} />
}

/**
 * Lineage, usage and results have a tab once there is something in them. Until
 * then Details says there is none yet; the tab stays for whoever has it open.
 */
function useSampleContentTabs(
  page: SamplePage,
  sample: SampleRecord,
  usageCount: number,
) {
  const { derivedSamples, parents, events, reservations } = page
  const pathname = useLocation({ select: (location) => location.pathname })
  const results = useRecordResults(sample.id).data?.total
  const linked = useLinkedExperiments(sample.id).data?.length
  const params = { sampleId: sample.id }

  const lineage =
    derivedSamples.data && parents.data
      ? derivedSamples.data.length + parents.data.length
      : undefined

  const usage = events.data && reservations.data ? usageCount : undefined

  const tabs = [
    {
      label: t('library.samples.record.lineage'),
      count: lineage,
      empty: lineage === 0,
      link: linkOptions({ to: '/samples/$sampleId/lineage', params }),
    },
    {
      label: t('library.samples.record.usage'),
      count: usage || undefined,
      empty: usage === 0 && linked === 0,
      link: linkOptions({ to: '/samples/$sampleId/usage', params }),
    },
    {
      label: t('library.samples.record.measurements'),
      count: results,
      empty: results === 0,
      link: linkOptions({ to: '/samples/$sampleId/measurements', params }),
    },
  ]

  return tabs.flatMap(({ empty, ...tab }) =>
    empty && !pathname.endsWith(tab.link.to.replace('/samples/$sampleId', ''))
      ? []
      : [tab],
  )
}

function SampleRecordPage({
  page,
  sample,
}: {
  page: SamplePage
  sample: SampleRecord
}) {
  const { setDialog, events, names } = page

  const flags = samplePageFlags(page, sample)
  const { status, params, withdrawable, hasReading, usageCount } = flags
  const contentTabs = useSampleContentTabs(page, sample, usageCount)
  const live = !flags.terminal && !flags.archived

  const state = describeSampleState(sample, {
    events: events.data,
    userName: (userId) => names.names[userId] ?? null,
  })

  return (
    <SampleFieldsEditProvider>
      <RecordPage
        recordId={sample.id}
        aliasRecordId={sample.id}
        trail={[
          {
            label: t('library.samples.record.samples'),
            link: { to: '/samples' },
          },
          { label: sample.identifier, mono: true },
        ]}
        title={sample.title}
        identifier={sample.identifier}
        status={{
          tone: status.tone,
          label:
            status.tone === 'progress' && hasReading
              ? t('library.samples.record.reserved')
              : status.label,
        }}
        facts={sampleFacts(sample)}
        actions={
          <SampleActions sample={sample} flags={flags} onDialog={setDialog} />
        }
        favourite={{ kind: 'record', objectId: sample.id, client: page.client }}
        moreLabel={t('library.samples.record.moreSampleActions')}
        more={
          live ? (
            <SampleMoreItems
              page={page}
              sample={sample}
              flags={flags}
              onDialog={setDialog}
            />
          ) : null
        }
        stateLine={
          state ? (
            <RecordStateLine
              tone={state.tone}
              action={<SampleBannerAction page={page} flags={flags} />}
            >
              <span className="font-medium">{state.title}</span> {state.body}
            </RecordStateLine>
          ) : null
        }
        tabs={{
          mode: 'url',
          label: t('library.samples.record.sampleSections'),
          items: [
            {
              label: t('library.samples.record.details'),
              link: {
                to: '/samples/$sampleId',
                params,
                activeOptions: { exact: true },
              },
            },
            ...contentTabs,
            {
              label: t('library.samples.record.sequences'),
              link: { to: '/samples/$sampleId/sequences', params },
            },
            {
              label: t('library.samples.record.history'),
              end: true,
              link: { to: '/samples/$sampleId/history', params },
            },
          ],
        }}
        sideLabel={t('library.samples.record.sampleContext')}
        side={<SampleSidePanel page={page} sample={sample} live={live} />}
        overlays={<SampleDialogs page={page} sample={sample} />}
        flush
      >
        <SampleActionsProvider
          actions={{
            openWithdraw: () => setDialog('withdraw'),
            openReserve: () => setDialog('reserve'),
            openAliquot: () => setDialog('aliquot'),
            openMove: () => setDialog('move'),
            canWithdraw: withdrawable,
            live,
          }}
        >
          <Outlet />
        </SampleActionsProvider>
      </RecordPage>
    </SampleFieldsEditProvider>
  )
}

function SampleSidePanel({
  page,
  sample,
  live,
}: {
  page: SamplePage
  sample: SampleRecord
  live: boolean
}) {
  const { labelChoice, setDialog, measurements, invalidate, project } = page
  const { state, allowEdit } = samplePageFlags(page, sample)

  return (
    <RecordSide
      properties={
        <SampleSideProperties
          sample={sample}
          project={project.data ?? null}
          onEdit={allowEdit && live ? () => setDialog('edit') : undefined}
        />
      }
      extra={
        live ? (
          <>
            {state === 'quarantined' ? (
              <InspectorSection
                title={t('library.samples.record.releaseChecks')}
              >
                <ReleaseChecksPanel
                  sampleId={sample.id}
                  client={page.client}
                  measurementCount={measurements.data?.length}
                />
              </InspectorSection>
            ) : null}
            <InspectorSection
              title={t('settings.sampleWorkflows.onSample.title')}
            >
              <SampleWorkflowPanel
                sampleId={sample.id}
                sampleType={sample.sampleType ?? null}
                canMove={allowEdit}
              />
            </InspectorSection>
            <InspectorSection title={t('library.samples.record.holdTime')}>
              <SampleHoldMeter record={sample} />
              {allowEdit ? (
                <Button
                  size="sm"
                  className="mt-2"
                  onClick={() => setDialog('hold')}
                >
                  {t('library.samples.record.editHold')}
                </Button>
              ) : null}
            </InspectorSection>
          </>
        ) : null
      }
      label={
        <InspectorSection
          title={t('library.samples.record.label')}
          action={
            live ? (
              <PrintLabelButton record={sample} onPrinted={invalidate} />
            ) : null
          }
        >
          <SampleLabelCard record={sample} template={labelChoice.chosen} />
        </InspectorSection>
      }
      links={{ id: sample.id }}
      activity={{
        recordId: sample.id,
        historyLink: {
          to: '/samples/$sampleId/history',
          params: { sampleId: sample.id },
        },
      }}
    />
  )
}

function SampleDialogs({
  page,
  sample,
}: {
  page: SamplePage
  sample: SampleRecord
}) {
  const {
    canManageStorage,
    labelChoice,
    dialog,
    setDialog,
    retry,
    releaseFailure,
    setReleaseFailure,
    withdraw,
    aliquot,
    pool,
    reserve,
    move,
    release,
    edit,
    hold,
    receive,
    archive,
    restore,
    quarantine,
    dispose,
  } = page

  const typed = typedInputs(retry, sample)

  const { params, state } = samplePageFlags(page, sample)

  const dialogs = {
    withdraw: (
      <WithdrawDialog
        open
        onOpenChange={(open) => setDialog(open ? 'withdraw' : null)}
        sample={sample}
        busy={withdraw.isPending}
        client={page.client}
        onSubmit={(input) => withdraw.mutate(input)}
      />
    ),
    aliquot: (
      <AliquotDialog
        open
        onOpenChange={(open) => {
          setDialog(open ? 'aliquot' : null)

          if (!open) aliquot.reset()
        }}
        sample={sample}
        busy={aliquot.isPending}
        client={page.client}
        canManageStorage={canManageStorage}
        error={
          aliquot.isError
            ? describeWithdrawError(aliquot.error, sample.quantityUnit)
            : null
        }
        created={aliquot.data?.derivedSamples ?? null}
        onSubmit={(input) => aliquot.mutate(input)}
      />
    ),
    pool: (
      <PoolDialog
        open
        onOpenChange={(open) => {
          setDialog(open ? 'pool' : null)

          if (!open) pool.reset()
        }}
        sample={sample}
        busy={pool.isPending}
        canManageStorage={canManageStorage}
        error={
          pool.isError
            ? describeWithdrawError(pool.error, sample.quantityUnit)
            : null
        }
        created={pool.data ?? null}
        onSubmit={(input) => pool.mutate(input)}
      />
    ),
    reserve: (
      <ReserveDialog
        open
        onOpenChange={(open) => setDialog(open ? 'reserve' : null)}
        sample={sample}
        busy={reserve.isPending}
        onSubmit={(input) => reserve.mutate(input)}
      />
    ),
    move: (
      <MoveSampleDialog
        open
        onOpenChange={(open) => setDialog(open ? 'move' : null)}
        sample={sample}
        busy={move.isPending}
        initial={typed.move}
        onSubmit={(choice) => move.mutate({ choice })}
        canManageStorage={canManageStorage}
      />
    ),
    edit: (
      <EditDetailsDialog
        sample={sample}
        busy={edit.isPending}
        initial={typed.edit}
        onClose={() => setDialog(null)}
        onSubmit={(value) =>
          edit.mutate({
            title: value.title,
            tags: value.tags,
            properties: { notes: value.notes },
            reason: value.reason,
          })
        }
      />
    ),
    hold: (
      <EditHoldDialog
        sample={sample}
        busy={hold.isPending}
        initial={typed.hold}
        onClose={() => setDialog(null)}
        onSubmit={({ reason, ...value }) =>
          hold.mutate({ properties: value, reason })
        }
      />
    ),
    receive: (
      <ReceiveStockDialog
        sample={sample}
        busy={receive.isPending}
        canManageStorage={canManageStorage}
        onClose={() => setDialog(null)}
        onSubmit={(value) => receive.mutate(value)}
      />
    ),
    archive: (
      <ReasonDialog
        open
        onOpenChange={(o) => setDialog(o ? 'archive' : null)}
        title={t('library.samples.record.archive2', {
          identifier: sample.identifier,
        })}
        label={t('library.samples.record.reasonOptional')}
        required={false}
        busy={archive.isPending}
        initial={typed.reason('archive')}
        onSubmit={(value) => archive.mutate({ notes: value || undefined })}
      />
    ),
    restore: (
      <ReasonDialog
        open
        onOpenChange={(o) => setDialog(o ? 'restore' : null)}
        title={t('library.samples.record.restore', {
          identifier: sample.identifier,
        })}
        label={t('library.samples.record.reasonOptional')}
        required={false}
        busy={restore.isPending}
        initial={typed.reason('restore')}
        onSubmit={(value) => restore.mutate({ notes: value || undefined })}
      />
    ),
    release: (
      <ReasonDialog
        open
        onOpenChange={(o) => {
          setDialog(o ? 'release' : null)

          if (!o) setReleaseFailure(null)
        }}
        title={`${state === 'quarantined' ? t('library.samples.record.release2') : 'Re-qualify'} ${sample.identifier}`}
        notice={
          releaseFailure ? (
            <div role="alert" className="text-label text-danger-text">
              <p className="m-0 font-medium">
                {t('library.samples.record.notReleasedTheseReleaseChecks')}
              </p>
              <ul className="m-0 mt-1 pl-4">
                {releaseFailure.map((label) => (
                  <li key={label}>{label}</li>
                ))}
              </ul>
              <p className="m-0 mt-1">
                {rich('library.samples.record.openMeasurementsToSeeThe', {
                  link: (text) => (
                    <Link
                      to="/samples/$sampleId/measurements"
                      params={params}
                      className="text-link"
                      onClick={() => setDialog(null)}
                    >
                      {text}
                    </Link>
                  ),
                })}
              </p>
            </div>
          ) : null
        }
        label={t('library.samples.record.notesOptional')}
        required={false}
        busy={release.isPending}
        onSubmit={(value) => release.mutate({ notes: value || undefined })}
      />
    ),
    quarantine: (
      <ReasonDialog
        open
        onOpenChange={(o) => setDialog(o ? 'quarantine' : null)}
        title={t('library.samples.record.quarantine2', {
          identifier: sample.identifier,
        })}
        label={t('library.samples.record.reason')}
        required
        busy={quarantine.isPending}
        initial={typed.reason('quarantine')}
        onSubmit={(value) => quarantine.mutate({ reason: value })}
      />
    ),
    dispose: (
      <ReasonDialog
        open
        onOpenChange={(o) => setDialog(o ? 'dispose' : null)}
        title={t('library.samples.record.recordDisposalOf', {
          identifier: sample.identifier,
        })}
        label={t('library.samples.record.disposalReason')}
        required
        busy={dispose.isPending}
        initial={typed.reason('dispose')}
        onSubmit={(value) => dispose.mutate({ reason: value })}
      />
    ),
  } satisfies Record<NonNullable<SampleDialog>, React.ReactElement>

  return (
    <div>
      {dialog ? dialogs[dialog] : null}

      {/* LAB-05.2 / DEC-10: the label document the header's Print label sends
          to the browser's print dialog. It is mounted with the sample frame so
      the action works from every tab; on screen it is hidden, and in print
      only this document reaches the sheet. */}
      <SampleLabelPrint record={sample} template={labelChoice.chosen} />
    </div>
  )
}

function ReasonDialog({
  open,
  onOpenChange,
  title,
  label,
  required,
  busy,
  notice,
  initial,
  onSubmit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  label: string
  required: boolean
  busy: boolean
  notice?: React.ReactNode
  // What was typed last time, when the server refused that save.
  initial?: string
  onSubmit: (value: string) => void
}) {
  const [value, setValue] = useState(initial ?? '')
  const blocked = busy || (required && !value.trim())

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(420px,calc(100vw-32px))]">
        <DialogHeader title={title} />
        <DialogBody>
          {notice}
          <Field label={label} required={required}>
            <Input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              autoFocus
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={blocked}
            onClick={() => onSubmit(value.trim())}
          >
            {t('common.actions.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
