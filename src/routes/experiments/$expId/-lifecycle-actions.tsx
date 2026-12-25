import { ShareWithClientDialog } from '#/components/client-sharing/share-with-client-dialog'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import { projectOption } from '#/components/record-picker/entity-options'
import { useState } from 'react'
import { Link, useLocation, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { Field, Input } from '#/components/ui/input'
import { toast } from '#/components/ui/sonner'
import { Icon } from '#/components/icons'
import {
  RecordActionItems,
  RecordActionsMenu,
  RecordMainActionsSlot,
  useOfferedRecordActions,
  useRecordMainActionsHosted,
} from '#/components/notebook/record-actions'
import type { RecordAction } from '#/components/notebook/record-actions'
import {
  MainActionsPlace,
  usePhoneChecklist,
  useStepsLeft,
} from '#/components/notebook/phone-checklist-place'
import type { NextStep } from '#/components/experiments/next-step'
import { useFavouriteState } from '#/lib/favourites'
import { bookInstrumentLink } from '#/components/experiments/book-instrument'
import { SaveAsTemplateDialog } from '#/components/experiments/save-as-template-dialog'
import {
  archiveExperiment,
  restoreExperiment,
  createNewRun,
  deleteExperimentDraft,
  moveExperimentToProject,
  setExperimentStatus,
  startExperimentRecord,
} from '#/lib/experiment-lifecycle'
import { notebookDataClient, notebookQueryKeys } from '#/lib/notebook-data'
import { moveRecordNow } from '#/lib/record-board'
import { customFinish } from '#/lib/record-workflows'
import { useRecordWorkflow } from '#/lib/use-record-workflow'
import { experimentQueryKeys } from '../$expId'
import { fetchExperimentRecord } from '../-experiment-data'
import type { ExperimentRecordRow } from '../-experiment-data'
import {
  describeExperimentError,
  experimentEntity,
  experimentGuess,
  guessNotebookRecord,
  startedStatus,
} from '../-experiment-instant'
import { useInstantSave } from '#/lib/instant'
import type { useExperimentRecord } from '../$expId'
import { SubmitLabel } from '#/components/experiments/submit-label'
import {
  SeriesOffer,
  useJoinSeries,
} from '#/components/experiments/series-offer'
import {
  dissolveSeries,
  seriesQueryKeys,
  startSeries,
  useIsSeriesHead,
  useSeriesMembership,
} from '#/lib/experiment-series'
import { FollowMenuItem } from '#/components/record-page/record-page'
import { isCustomStatus, statusIsIn } from '#/lib/workflow-words'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

type ExperimentRow = NonNullable<ReturnType<typeof useExperimentRecord>['data']>

const AUTHOR_ACTIONS: ReadonlySet<string> = new Set([
  'submit',
  'link-records',
  'withdraw',
  'duplicate',
])

function groupOfOffered(action: RecordAction): 'do' | 'share' | 'manage' {
  if (['submit', 'open-review', 'link-records', 'withdraw'].includes(action.id))
    return 'do'

  if (action.id === 'duplicate') return 'manage'

  return 'share'
}

type DialogKind =
  | 'hold'
  | 'move'
  | 'run'
  | 'template'
  | 'archive'
  | 'delete'
  | 'share'
  | 'dissolve'
  | null

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : t('projects.lifecycle.failed')
}

export function ExperimentLifecycleActions({
  experiment: e,
  canWrite = true,
  nextStep,
  reviewRevisionId,
}: {
  experiment: ExperimentRow

  canWrite?: boolean

  nextStep: NextStep

  reviewRevisionId?: string
}) {
  const allOffered = useOfferedRecordActions()
  const custom = customFinish(useRecordWorkflow('experiment').data)

  const offered = nextStep.authoring
    ? allOffered
    : allOffered.filter((action) => !AUTHOR_ACTIONS.has(action.id))

  const favourite = useFavouriteState('record', e.id)
  const hosted = useRecordMainActionsHosted()
  const navigate = useNavigate()
  const [dialog, setDialog] = useState<DialogKind>(null)
  const [reason, setReason] = useState('')

  const [runTitle, setRunTitle] = useState(() =>
    t('projects.lifecycle.runTitle', { title: e.title }),
  )

  const [moveTo, setMoveTo] = useState('')
  const membership = useSeriesMembership(e.id)
  const seriesHead = useIsSeriesHead(e.id)
  const joinSeries = useJoinSeries()
  const [joinOnRun, setJoinOnRun] = useState(false)

  const projects = useQuery({
    queryKey: ['ui-port', 'experiment-move-projects'],
    queryFn: () =>
      notebookDataClient.list<{ id: string; title: string }>(
        'projects',
        '?select=id,title&archived_at=is.null&order=title.asc',
      ),
    enabled: dialog === 'move',
  })

  const openSubmit = () =>
    navigate({
      to: '/experiments/$expId/notebook',
      params: { expId: e.id },
      // SAFETY: the notebook route declares no search schema for one-shot
      search: { reopen: 'submit' } as never,
    })

  const close = () => {
    setDialog(null)
    setReason('')
  }

  const {
    start,
    startAndSubmit,
    hold,
    run,
    makeSeries,
    endSeries,
    move,
    archive,
    remove,
  } = useLifecycleMutations({
    experiment: e,
    reason,
    runTitle,
    joinOnRun,
    joinSeries,
    membership,
    moveTo,
    close,
    setReason,
    reopen: setDialog,
    finishStatus: custom?.finishStatus ?? null,
  })

  const archived = Boolean(e.archived_at)
  const isDraft = statusIsIn('experiment', e.status, 'not_started', ['draft'])

  const isActive =
    !isCustomStatus('experiment', e.status) && e.status === 'in_progress'

  const locked = Boolean(e.locked_at)
  const { primary, secondary } = nextStep

  const submitAfterStart = () =>
    startAndSubmit.mutate(undefined, { onSuccess: openSubmit })

  const submitFromHere =
    !hosted && !locked && (primary === 'submit' || secondary.includes('submit'))

  if (archived || !canWrite) {
    return (
      <>
        <MainActionsPlace>
          <RecordMainActionsSlot />
        </MainActionsPlace>
        <RecordActionsMenu actions={offered} />
      </>
    )
  }

  const offeredIn = (group: 'do' | 'share' | 'manage') =>
    offered.filter((action) => groupOfOffered(action) === group)

  const items = (group: 'do' | 'share' | 'manage') => offeredIn(group)
  const author = nextStep.authoring

  return (
    <>
      <MainActionsPlace>
        <LifecycleHeaderButtons
          experiment={e}
          nextStep={nextStep}
          reviewRevisionId={reviewRevisionId}
          submitFromHere={submitFromHere}
          holdPending={hold.isPending}
          startPending={start.isPending || startAndSubmit.isPending}
          onStart={() => start.mutate()}
          onStartAndSubmit={submitAfterStart}
          onHold={hold.mutate}
        />
        {/* Submit and Sign, handed up by the notebook while it is open. */}
        <RecordMainActionsSlot />
      </MainActionsPlace>
      <LifecycleMenu
        experiment={e}
        nextStep={nextStep}
        reviewRevisionId={reviewRevisionId}
        items={items}
        author={author}
        isActive={isActive}
        isDraft={isDraft}
        locked={locked}
        favourite={{
          isFavourite: favourite.isFavourite,
          pending: favourite.pending,
          setFavourite: favourite.setFavourite,
        }}
        membership={{ inSeries: Boolean(membership.data) }}
        seriesHead={{ isHead: Boolean(seriesHead.data) }}
        makeSeries={{
          pending: makeSeries.isPending,
          start: () => makeSeries.mutate(),
        }}
        onDialog={setDialog}
        onSubmit={
          submitFromHere && secondary.includes('submit')
            ? primary === 'start'
              ? submitAfterStart
              : () => void openSubmit()
            : undefined
        }
        submitPending={startAndSubmit.isPending}
        onBookInstrument={() => void navigate(bookInstrumentLink(e.id))}
        onRequestChanges={() =>
          void navigate({
            to: '/review/$revisionId',
            params: { revisionId: reviewRevisionId ?? '' },
            search: { decide: 'request_changes' },
          })
        }
      />
      <LifecycleDialogs
        experiment={e}
        dialog={dialog}
        onClose={close}
        holdPending={hold.isPending}
        onHold={() => hold.mutate('on_hold')}
        reason={reason}
        onReasonChange={setReason}
        runPending={run.isPending}
        onRun={() => run.mutate()}
        runTitle={runTitle}
        onRunTitleChange={setRunTitle}
        joinOnRun={joinOnRun}
        onJoinOnRunChange={setJoinOnRun}
        dissolvePending={endSeries.isPending}
        onDissolve={() => endSeries.mutate()}
        movePending={move.isPending}
        onMove={() => move.mutate()}
        moveTo={moveTo}
        onMoveToChange={setMoveTo}
        projectOptions={(projects.data ?? [])
          .filter((project) => project.id !== e.project_id)
          .map((project) => projectOption(project))}
        archivePending={archive.isPending}
        onArchive={() => archive.mutate()}
        removePending={remove.isPending}
        onRemove={() => remove.mutate()}
      />
    </>
  )
}

function useLifecycleMutations({
  experiment: e,
  reason,
  runTitle,
  joinOnRun,
  joinSeries,
  membership,
  moveTo,
  close,
  setReason,
  reopen,
  finishStatus,
}: {
  experiment: ExperimentRow
  reason: string
  runTitle: string
  joinOnRun: boolean
  joinSeries: ReturnType<typeof useJoinSeries>
  membership: ReturnType<typeof useSeriesMembership>
  moveTo: string
  close: () => void
  setReason: (reason: string) => void
  reopen: (dialog: 'hold' | 'move') => void

  finishStatus: string | null
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const refresh = async () => {
    await queryClient.invalidateQueries({
      queryKey: experimentQueryKeys.record(e.id),
    })

    await queryClient.invalidateQueries({
      queryKey: notebookQueryKeys.record(e.id),
    })
    await queryClient.invalidateQueries({
      queryKey: ['ui-port', 'experiments'],
    })
  }

  // Saves that show at once: the status, the archive and the project change
  // on screen first and the server confirms behind them. A refusal puts the
  // old value back and says why.
  const instant = <Input,>(options: {
    apply: (draft: ExperimentRecordRow, input: Input) => void
    save: (input: Input, confirmed: ExperimentRecordRow) => Promise<void>
    onSaved?: (input: Input) => void
    // Hand back what was typed so the dialog can reopen with it.
    onFailed?: (input: Input) => void
    // What the notebook below the header should show meanwhile.
    notebook?: (input: Input) => Parameters<typeof guessNotebookRecord>[2]
  }) => ({
    key: () => e.id,
    describeError: describeExperimentError,
    apply: (draft: ExperimentRecordRow, input: Input) => {
      options.apply(draft, input)

      if (options.notebook)
        guessNotebookRecord(queryClient, e.id, options.notebook(input))
    },
    // The server answers these calls with nothing, so read the row back and
    // hand it over while the guess still shows: no flicker to the old value.
    save: async (input: Input, confirmed: ExperimentRecordRow) => {
      await options.save(input, confirmed)

      const row = await fetchExperimentRecord(e.id)

      if (!row) throw new Error(t('projects.lifecycle.failed'))

      return row
    },
    row: (row: ExperimentRecordRow) => row,
    onSaved: (row: ExperimentRecordRow, input: Input) => {
      queryClient.setQueryData(experimentQueryKeys.record(e.id), row)
      options.onSaved?.(input)
    },
    onFailed: (_error: Error, input: Input) => {
      if (options.notebook)
        void queryClient.invalidateQueries({
          queryKey: notebookQueryKeys.record(e.id),
        })
      options.onFailed?.(input)
    },
    invalidates: () => [
      notebookQueryKeys.record(e.id),
      ['ui-port', 'experiments'],
    ],
    // The refusal may mean our copy is out of date: read it again.
    refetch: () =>
      queryClient.invalidateQueries({
        queryKey: experimentQueryKeys.record(e.id),
      }),
  })

  const startSave = useInstantSave(
    experimentEntity,
    instant<undefined>({
      apply: experimentGuess.start,
      notebook: () => ({ status: startedStatus() }),
      save: (_input, confirmed) =>
        startExperimentRecord(notebookDataClient, {
          recordId: e.id,
          expectedMetadataVersion: confirmed.metadata_version,
        }),
      onSaved: () => toast(t('projects.lifecycle.started')),
    }),
  )

  const start = {
    isPending: false,
    mutate: () => void startSave.run(undefined),
  }

  // Start, then Submit: submitting is a signed record, so this one waits for
  // the server before the page moves on to the submit dialog.
  const startAndSubmit = useMutation({
    mutationFn: () =>
      startExperimentRecord(notebookDataClient, { recordId: e.id }),
    onSuccess: async () => {
      await refresh()
      toast(t('projects.lifecycle.started'))
    },
    onError: (error) => toast.error(errorText(error)),
  })

  // The reason is read now: the dialog closes and clears it before the save
  // runs, so it travels with the input.
  const holdSave = useInstantSave(
    experimentEntity,
    instant<{
      status: 'on_hold' | 'in_progress' | 'completed'
      reason: string
      typed: string
    }>({
      apply: (draft, { status }) =>
        experimentGuess.status(
          draft,
          status === 'completed' && finishStatus ? finishStatus : status,
        ),
      notebook: ({ status }) => ({
        status: status === 'completed' && finishStatus ? finishStatus : status,
      }),
      save: ({ status, reason: typed }, confirmed) =>
        status === 'completed' && finishStatus
          ? moveRecordNow(notebookDataClient, {
              recordId: e.id,
              status: finishStatus,
              reason: typed,
            })
          : setExperimentStatus(notebookDataClient, {
              recordId: e.id,
              expectedMetadataVersion: confirmed.metadata_version,
              status,
              reason: typed,
            }),
      onFailed: ({ status, typed }) => {
        if (status !== 'on_hold') return

        setReason(typed)
        reopen('hold')
      },
      onSaved: ({ status }) =>
        toast(
          status === 'on_hold'
            ? t('projects.lifecycle.onHold')
            : status === 'completed'
              ? t('projects.lifecycle.finished')
              : e.status === 'completed'
                ? t('projects.lifecycle.reopened')
                : t('projects.lifecycle.resumed'),
        ),
    }),
  )

  const hold = {
    isPending: false,
    mutate: (status: 'on_hold' | 'in_progress' | 'completed') => {
      const typed =
        reason.trim() ||
        (status === 'on_hold'
          ? t('projects.lifecycle.holdReason')
          : status === 'completed'
            ? t('projects.lifecycle.finishReason')
            : e.status === 'completed'
              ? t('projects.lifecycle.reopenReason')
              : t('projects.lifecycle.resumeReason'))

      close()
      void holdSave.run({ status, reason: typed, typed: reason })
    },
  }

  const run = useMutation({
    mutationFn: () =>
      createNewRun(notebookDataClient, {
        source: {
          id: e.id,
          projectId: e.project_id,
          identifier: e.identifier,
          title: e.title,
          tags: e.tags ?? [],
        },
        title: runTitle,
      }),
    onSuccess: async (record) => {
      close()

      if (joinOnRun) await joinSeries(membership.data, record.id)
      await queryClient.invalidateQueries({
        queryKey: ['ui-port', 'experiments'],
      })
      toast(t('projects.lifecycle.created', { identifier: record.identifier }))
      await navigate({
        to: '/experiments/$expId/notebook',
        params: { expId: record.id },
      })
    },
    onError: (error) => toast.error(errorText(error)),
  })

  const makeSeries = useMutation({
    mutationFn: () => startSeries(notebookDataClient, e.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: seriesQueryKeys.all })
      toast(t('projects.series.start.done'))
      await navigate({
        to: '/experiments/$expId/series',
        params: { expId: e.id },
      })
    },
    onError: (error) => toast.error(errorText(error)),
  })

  const endSeries = useMutation({
    mutationFn: () => dissolveSeries(notebookDataClient, e.id),
    onSuccess: async () => {
      close()
      await queryClient.invalidateQueries({ queryKey: seriesQueryKeys.all })
      toast(t('projects.series.dissolve.done'))
      await navigate({
        to: '/experiments/$expId/notebook',
        params: { expId: e.id },
      })
    },
    onError: (error) => toast.error(errorText(error)),
  })

  const moveSave = useInstantSave(
    experimentEntity,
    instant<string>({
      apply: experimentGuess.move,
      save: (projectId, confirmed) =>
        moveExperimentToProject(notebookDataClient, {
          recordId: e.id,
          projectId,
          expectedMetadataVersion: confirmed.metadata_version,
        }),
      onFailed: () => reopen('move'),
      onSaved: () => toast(t('projects.lifecycle.moved')),
    }),
  )

  const move = {
    isPending: false,
    mutate: () => {
      close()
      void moveSave.run(moveTo)
    },
  }

  const restoreSave = useInstantSave(
    experimentEntity,
    instant<undefined>({
      apply: experimentGuess.restore,
      notebook: () => ({ archivedAt: null }),
      save: (_input, confirmed) =>
        restoreExperiment(notebookDataClient, e.id, confirmed.metadata_version),
    }),
  )

  const archiveSave = useInstantSave(
    experimentEntity,
    instant<undefined>({
      apply: experimentGuess.archive,
      notebook: () => ({ archivedAt: new Date().toISOString() }),
      save: (_input, confirmed) =>
        archiveExperiment(notebookDataClient, e.id, confirmed.metadata_version),
      // Undo is a restore through the same path, so it shows at once too and
      // waits its turn if the archive is still saving.
      onSaved: () =>
        toast(t('projects.lifecycle.archived'), {
          action: {
            label: t('common.actions.undo'),
            onClick: () => void restoreSave.run(undefined),
          },
        }),
    }),
  )

  const archive = {
    isPending: false,
    mutate: () => {
      close()
      void archiveSave.run(undefined)
    },
  }

  const remove = useMutation({
    mutationFn: () => deleteExperimentDraft(notebookDataClient, e.id),
    onSuccess: async () => {
      close()
      await queryClient.invalidateQueries({
        queryKey: ['ui-port', 'experiments'],
      })
      toast(t('projects.lifecycle.deleted'))
      await navigate({ to: '/experiments' })
    },
    onError: (error) => toast.error(errorText(error)),
  })

  return {
    start,
    startAndSubmit,
    hold,
    run,
    makeSeries,
    endSeries,
    move,
    archive,
    remove,
  }
}

function LifecycleHeaderButtons({
  experiment,
  nextStep,
  reviewRevisionId,
  submitFromHere,
  holdPending,
  startPending,
  onStart,
  onStartAndSubmit,
  onHold,
}: {
  experiment: ExperimentRow
  nextStep: NextStep
  reviewRevisionId?: string
  submitFromHere: boolean
  holdPending: boolean
  startPending: boolean
  onStart: () => void
  onStartAndSubmit: () => void
  onHold: (status: 'on_hold' | 'in_progress' | 'completed') => void
}) {
  const e = experiment
  const { primary, secondary } = nextStep

  const onReviewPage = useLocation({
    select: (location) => location.pathname.includes('/review/'),
  })

  const submitLink = (variant: 'primary' | 'secondary') => {
    // SAFETY: the notebook route declares no search schema for one-shot

    return (
      <Button
        variant={variant}
        className={cn(variant === 'secondary' && 'max-md:hidden')}
        nativeButton={false}
        render={
          <Link
            to="/experiments/$expId/notebook"
            params={{ expId: e.id }}
            search={{ reopen: 'submit' } as never}
          />
        }
      >
        <SubmitLabel status={e.status} />
      </Button>
    )
  }

  const decideLink = (decide: 'approve' | 'request_changes') => (
    <Button
      variant={decide === 'approve' ? 'primary' : 'secondary'}
      className={cn(
        decide === 'request_changes' && 'max-md:hidden',
        onReviewPage && 'xl:hidden',
      )}
      nativeButton={false}
      render={
        <Link
          to="/review/$revisionId"
          params={{ revisionId: reviewRevisionId ?? '' }}
          search={{ decide }}
        />
      }
    >
      {decide === 'approve'
        ? t('projects.lifecycle.approve')
        : t('projects.lifecycle.requestChanges')}
    </Button>
  )

  return (
    <>
      {nextStep.reviewing && reviewRevisionId ? (
        <>
          {decideLink('request_changes')}
          {decideLink('approve')}
        </>
      ) : null}
      {secondary.includes('reopen') ? (
        <Button
          icon="play"
          disabled={holdPending}
          onClick={() => onHold('in_progress')}
        >
          {t('projects.lifecycle.reopen')}
        </Button>
      ) : null}
      {secondary.includes('submit') && submitFromHere && primary === 'start' ? (
        <Button
          className="max-md:hidden"
          disabled={startPending}
          onClick={onStartAndSubmit}
        >
          <SubmitLabel status={e.status} />
        </Button>
      ) : null}
      {secondary.includes('submit') && submitFromHere && primary !== 'start'
        ? submitLink('secondary')
        : null}
      {primary === 'start' ? (
        <Button
          variant="primary"
          icon="play"
          disabled={startPending}
          onClick={onStart}
          aria-label={t('projects.lifecycle.start')}
        >
          <ShortOnPhone
            short={t('projects.lifecycle.startShort')}
            full={t('projects.lifecycle.start')}
          />
        </Button>
      ) : null}
      {primary === 'finish' ? (
        <FinishButton disabled={holdPending} onFinish={onHold} />
      ) : null}
      {primary === 'resume' ? (
        <Button
          variant="primary"
          icon="play"
          disabled={holdPending}
          onClick={() => onHold('in_progress')}
        >
          {t('projects.lifecycle.resume')}
        </Button>
      ) : null}
      {primary === 'submit' && submitFromHere ? submitLink('primary') : null}
    </>
  )
}

function FinishButton({
  disabled,
  onFinish,
}: {
  disabled: boolean
  onFinish: (status: 'completed') => void
}) {
  return (
    <Button
      variant={useStepsLeft() ? 'secondary' : 'primary'}
      icon="check"
      disabled={disabled}
      onClick={() => onFinish('completed')}
      aria-label={t('projects.lifecycle.finish')}
    >
      <ShortOnPhone
        short={t('projects.lifecycle.finishShort')}
        full={t('projects.lifecycle.finish')}
      />
    </Button>
  )
}

/** The page already says which experiment it is, so a phone needs the verb only. */
function ShortOnPhone({ short, full }: { short: string; full: string }) {
  // Under the steps the button has the whole row.
  if (usePhoneChecklist()?.open) return <>{full}</>

  return (
    <>
      <span className="max-md:hidden">{full}</span>
      <span className="md:hidden">{short}</span>
    </>
  )
}

function LifecycleMenu({
  experiment,
  nextStep,
  reviewRevisionId: reviewReviewId,
  items,
  author,
  isActive,
  isDraft,
  locked,
  favourite,
  membership,
  seriesHead,
  makeSeries,
  onDialog,
  onSubmit,
  submitPending,
  onBookInstrument,
  onRequestChanges,
}: {
  experiment: ExperimentRow
  nextStep: NextStep
  reviewRevisionId?: string
  items: (group: 'do' | 'share' | 'manage') => RecordAction[]
  author: boolean
  isActive: boolean
  isDraft: boolean
  locked: boolean
  favourite: {
    isFavourite: boolean
    pending: boolean
    setFavourite: (next: boolean) => void
  }
  membership: { inSeries: boolean }
  seriesHead: { isHead: boolean }
  makeSeries: { pending: boolean; start: () => void }
  onDialog: (kind: DialogKind) => void
  onSubmit?: () => void
  submitPending: boolean
  onBookInstrument: () => void
  onRequestChanges: () => void
}) {
  const e = experiment

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="quiet"
            size="icon"
            aria-label={t('projects.lifecycle.more')}
          >
            <Icon name="more" size={14} />
          </Button>
        }
      />
      <DropdownMenuContent align="end">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            {t('projects.lifecycle.menu.do')}
          </DropdownMenuLabel>
          {nextStep.reviewing && reviewReviewId ? (
            <DropdownMenuItem
              icon="edit"
              className="md:hidden"
              onClick={onRequestChanges}
            >
              {t('projects.lifecycle.requestChanges')}
            </DropdownMenuItem>
          ) : null}
          {onSubmit ? (
            <DropdownMenuItem
              icon="check"
              className="md:hidden"
              disabled={submitPending}
              onClick={onSubmit}
            >
              {t('projects.lifecycle.submitForReview')}
            </DropdownMenuItem>
          ) : null}
          <RecordActionItems actions={items('do')} />
          {author && isActive ? (
            <DropdownMenuItem icon="pause" onClick={() => onDialog('hold')}>
              {t('projects.lifecycle.putOnHold')}
            </DropdownMenuItem>
          ) : null}
          {author && !locked ? (
            <DropdownMenuItem icon="calendar" onClick={onBookInstrument}>
              {t('projects.bookInstrument.label')}
            </DropdownMenuItem>
          ) : null}
          {author && e.project_id ? (
            <DropdownMenuItem icon="copy" onClick={() => onDialog('run')}>
              {t('projects.lifecycle.newRun')}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            {t('projects.lifecycle.menu.share')}
          </DropdownMenuLabel>
          {e.project_id && author ? (
            <DropdownMenuItem icon="share" onClick={() => onDialog('share')}>
              {t('projects.clientSharing.action')}
            </DropdownMenuItem>
          ) : null}
          <RecordActionItems actions={items('share')} />
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <LifecycleManageItems
          recordId={e.id}
          items={items}
          author={author}
          isDraft={isDraft}
          locked={locked}
          membership={membership}
          seriesHead={seriesHead}
          makeSeries={makeSeries}
          favourite={favourite}
          onDialog={onDialog}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function LifecycleManageItems({
  recordId,
  items,
  author,
  isDraft,
  locked,
  membership,
  seriesHead,
  makeSeries,
  favourite,
  onDialog,
}: {
  recordId: string
  items: (group: 'do' | 'share' | 'manage') => RecordAction[]
  author: boolean
  isDraft: boolean
  locked: boolean
  membership: { inSeries: boolean }
  seriesHead: { isHead: boolean }
  makeSeries: { pending: boolean; start: () => void }
  favourite: {
    isFavourite: boolean
    pending: boolean
    setFavourite: (next: boolean) => void
  }
  onDialog: (kind: DialogKind) => void
}) {
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>
        {t('projects.lifecycle.menu.manage')}
      </DropdownMenuLabel>
      <DropdownMenuItem
        icon="bookmark"
        disabled={favourite.pending}
        onClick={() => favourite.setFavourite(!favourite.isFavourite)}
      >
        {favourite.isFavourite
          ? t('projects.favouriteToggle.remove')
          : t('projects.favouriteToggle.add')}
      </DropdownMenuItem>
      <FollowMenuItem kind="record" objectId={recordId} />
      <RecordActionItems actions={items('manage')} />
      {author && !locked && !membership.inSeries && !seriesHead.isHead ? (
        <DropdownMenuItem
          icon="link"
          disabled={makeSeries.pending}
          onClick={makeSeries.start}
        >
          {t('projects.series.start.action')}
        </DropdownMenuItem>
      ) : null}
      {author && !locked && seriesHead.isHead ? (
        <DropdownMenuItem icon="link" onClick={() => onDialog('dissolve')}>
          {t('projects.series.dissolve.action')}
        </DropdownMenuItem>
      ) : null}
      {author ? (
        <>
          <DropdownMenuItem
            icon="template"
            onClick={() => onDialog('template')}
          >
            {t('projects.saveAsTemplate.submit')}
          </DropdownMenuItem>
          {isDraft ? (
            <DropdownMenuItem icon="move" onClick={() => onDialog('move')}>
              {t('projects.lifecycle.moveItem')}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem icon="archive" onClick={() => onDialog('archive')}>
            {t('projects.lifecycle.archive')}
          </DropdownMenuItem>
          {isDraft ? (
            <DropdownMenuItem danger onClick={() => onDialog('delete')}>
              {t('projects.lifecycle.deleteDraft')}
            </DropdownMenuItem>
          ) : null}
        </>
      ) : null}
    </DropdownMenuGroup>
  )
}

function LifecycleDialogs({
  experiment,
  dialog,
  onClose,
  holdPending,
  onHold,
  reason,
  onReasonChange,
  runPending,
  onRun,
  runTitle,
  onRunTitleChange,
  joinOnRun,
  onJoinOnRunChange,
  dissolvePending,
  onDissolve,
  movePending,
  onMove,
  moveTo,
  onMoveToChange,
  projectOptions,
  archivePending,
  onArchive,
  removePending,
  onRemove,
}: {
  experiment: ExperimentRow
  dialog: DialogKind
  onClose: () => void
  holdPending: boolean
  onHold: () => void
  reason: string
  onReasonChange: (value: string) => void
  runPending: boolean
  onRun: () => void
  runTitle: string
  onRunTitleChange: (value: string) => void
  joinOnRun: boolean
  onJoinOnRunChange: (value: boolean) => void
  dissolvePending: boolean
  onDissolve: () => void
  movePending: boolean
  onMove: () => void
  moveTo: string
  onMoveToChange: (value: string) => void
  projectOptions: React.ComponentProps<typeof PickerSelect>['options']
  archivePending: boolean
  onArchive: () => void
  removePending: boolean
  onRemove: () => void
}) {
  const e = experiment

  return (
    <>
      {dialog === 'share' ? (
        <ShareWithClientDialog
          open
          onOpenChange={(open) => (open ? null : onClose())}
          recordId={e.id}
        />
      ) : null}

      {dialog === 'template' ? (
        <SaveAsTemplateDialog
          open
          onOpenChange={(open) => (open ? null : onClose())}
          experiment={e}
        />
      ) : null}

      <Dialog
        open={dialog === 'hold'}
        onOpenChange={(open) => (open ? null : onClose())}
      >
        <DialogContent>
          <DialogHeader
            title={t('projects.lifecycle.holdDialog.title')}
            description={t('projects.lifecycle.holdDialog.body')}
          />
          <DialogBody>
            <Field label={t('projects.lifecycle.holdDialog.reason')} required>
              <Input
                value={reason}
                onChange={(event) => onReasonChange(event.target.value)}
                placeholder={t('projects.lifecycle.holdDialog.placeholder')}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <DialogClose
              render={<Button>{t('common.actions.cancel')}</Button>}
            />
            <Button
              variant="primary"
              disabled={!reason.trim() || holdPending}
              onClick={onHold}
            >
              {t('projects.lifecycle.putOnHold')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialog === 'run'}
        onOpenChange={(open) => (open ? null : onClose())}
      >
        <DialogContent>
          <DialogHeader
            title={t('projects.lifecycle.runDialog.title')}
            description={t('projects.lifecycle.runDialog.body')}
          />
          <DialogBody>
            <Field label={t('projects.lifecycle.runDialog.field')}>
              <Input
                value={runTitle}
                onChange={(event) => onRunTitleChange(event.target.value)}
              />
            </Field>
            <SeriesOffer
              sourceId={e.id}
              checked={joinOnRun}
              onChange={onJoinOnRunChange}
            />
          </DialogBody>
          <DialogFooter>
            <DialogClose
              render={<Button>{t('common.actions.cancel')}</Button>}
            />
            <Button variant="primary" disabled={runPending} onClick={onRun}>
              {t('projects.lifecycle.runDialog.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialog === 'dissolve'}
        onOpenChange={(open) => (open ? null : onClose())}
      >
        <DialogContent>
          <DialogHeader
            title={t('projects.series.dissolve.title', {
              identifier: e.identifier,
            })}
            description={t('projects.series.dissolve.body')}
          />
          <DialogFooter>
            <DialogClose
              render={<Button>{t('common.actions.cancel')}</Button>}
            />
            <Button
              variant="primary"
              disabled={dissolvePending}
              onClick={onDissolve}
            >
              {t('projects.series.dissolve.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialog === 'move'}
        onOpenChange={(open) => (open ? null : onClose())}
      >
        <DialogContent>
          <DialogHeader
            title={t('projects.lifecycle.moveDialog.title')}
            description={t('projects.lifecycle.moveDialog.body')}
          />
          <DialogBody>
            <Field label={t('projects.lifecycle.moveDialog.field')}>
              <PickerSelect
                noun="project"
                value={moveTo}
                onChange={onMoveToChange}
                options={projectOptions}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <DialogClose
              render={<Button>{t('common.actions.cancel')}</Button>}
            />
            <Button
              variant="primary"
              disabled={!moveTo || movePending}
              onClick={onMove}
            >
              {t('projects.lifecycle.moveDialog.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialog === 'archive'}
        onOpenChange={(open) => (open ? null : onClose())}
      >
        <DialogContent>
          <DialogHeader
            title={t('projects.lifecycle.archiveDialog.title', {
              identifier: e.identifier,
            })}
            description={t('projects.lifecycle.archiveDialog.body')}
          />
          <DialogFooter>
            <DialogClose
              render={<Button>{t('common.actions.cancel')}</Button>}
            />
            <Button
              variant="primary"
              disabled={archivePending}
              onClick={onArchive}
            >
              {t('projects.lifecycle.archive')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialog === 'delete'}
        onOpenChange={(open) => (open ? null : onClose())}
      >
        <DialogContent>
          <DialogHeader
            title={t('projects.lifecycle.deleteDialog.title', {
              identifier: e.identifier,
            })}
            description={t('projects.lifecycle.deleteDialog.body')}
          />
          <DialogFooter>
            <DialogClose
              render={<Button>{t('common.actions.cancel')}</Button>}
            />
            <Button
              variant="danger-fill"
              disabled={removePending}
              onClick={onRemove}
            >
              {t('projects.lifecycle.deleteDraft')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
