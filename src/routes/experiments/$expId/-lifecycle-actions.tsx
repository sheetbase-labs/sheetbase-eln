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
import { undoToast } from '#/lib/undo-toast'
import { Icon } from '#/components/icons'
import {
  RecordActionItems,
  RecordActionsMenu,
  RecordMainActionsSlot,
  useOfferedRecordActions,
  useRecordMainActionsHosted,
} from '#/components/notebook/record-actions'
import type { RecordAction } from '#/components/notebook/record-actions'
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

/** What the notebook offers only to the person who wrote it. */
const AUTHOR_ACTIONS: ReadonlySet<string> = new Set([
  'link-records',
  'withdraw',
  'duplicate',
])

/** The ⋯ menu's three groups: things you do, ways to share, and upkeep. */
function groupOfOffered(action: RecordAction): 'do' | 'share' | 'manage' {
  if (['open-review', 'link-records', 'withdraw'].includes(action.id))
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

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- A refused transition is a caught throw, untyped by definition; an Error supplies its message and anything else falls back.
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : t('projects.lifecycle.failed')
}

/**
 * The experiment's lifecycle in its header: the one next step as a button
 * (Start, Put on hold, Resume) and the rest in a menu (New run, Move,
 * Archive, Delete draft). Every transition is decided by the server, so a
 * refusal arrives as its message in a toast rather than a disabled control.
 */
export function ExperimentLifecycleActions({
  experiment: e,
  canWrite = true,
  nextStep,
  reviewRevisionId,
}: {
  experiment: ExperimentRow
  /** A viewer still gets Print and the exports, but none of the changes. */
  canWrite?: boolean
  /** The one primary button, and who it is for. */
  nextStep: NextStep
  /** The submitted version a reviewer decides on. */
  reviewRevisionId?: string
}) {
  const allOffered = useOfferedRecordActions()
  const custom = customFinish(useRecordWorkflow('experiment').data)

  // A reviewer reads the submitted version: the author's own actions on the
  // notebook (link records, withdraw, duplicate) are not theirs.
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

  const close = () => {
    setDialog(null)
    setReason('')
  }

  const { start, hold, run, makeSeries, endSeries, move, archive, remove } =
    useLifecycleMutations({
      experiment: e,
      reason,
      runTitle,
      joinOnRun,
      joinSeries,
      membership,
      moveTo,
      close,
      finishStatus: custom?.finishStatus ?? null,
    })

  const archived = Boolean(e.archived_at)
  const isDraft = statusIsIn('experiment', e.status, 'not_started', ['draft'])

  // Hold and resume are the built-in workflow's moves; a lab's own workflow moves from its status menu.
  const isActive =
    !isCustomStatus('experiment', e.status) && e.status === 'in_progress'

  const locked = Boolean(e.locked_at)
  const { primary, secondary } = nextStep

  // Submit is the main step of a running experiment. The notebook owns the
  // dialog, so it puts the button here itself while it is open; on the other
  // tabs this one takes you to the notebook with the dialog open.
  const submitFromHere =
    !hosted && !locked && (primary === 'submit' || secondary.includes('submit'))

  if (archived || !canWrite) {
    return (
      <>
        <RecordMainActionsSlot />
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
      <LifecycleHeaderButtons
        experiment={e}
        nextStep={nextStep}
        reviewRevisionId={reviewRevisionId}
        submitFromHere={submitFromHere}
        holdPending={hold.isPending}
        startPending={start.isPending}
        onStart={() => start.mutate()}
        onHold={hold.mutate}
      />
      {/* Submit and Sign, handed up by the notebook while it is open. */}
      <RecordMainActionsSlot />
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

/**
 * The lifecycle's writes. Each one closes its dialog, refreshes the record the
 * header and the notebook both read, and says what happened.
 */
function useLifecycleMutations({
  experiment: e,
  reason,
  runTitle,
  joinOnRun,
  joinSeries,
  membership,
  moveTo,
  close,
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
  /** The status Finish moves to in a lab's own workflow; null for the built-in one. */
  finishStatus: string | null
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const refresh = async () => {
    await queryClient.invalidateQueries({
      queryKey: experimentQueryKeys.record(e.id),
    })
    // The notebook reads the same record under its own key; a stale status
    // there would put the old lifecycle into the next submission.
    await queryClient.invalidateQueries({
      queryKey: notebookQueryKeys.record(e.id),
    })
    await queryClient.invalidateQueries({
      queryKey: ['ui-port', 'experiments'],
    })
  }

  const start = useMutation({
    mutationFn: () =>
      startExperimentRecord(notebookDataClient, { recordId: e.id }),
    onSuccess: async () => {
      await refresh()
      toast(t('projects.lifecycle.started'))
    },
    onError: (error) => toast.error(errorText(error)),
  })

  const hold = useMutation({
    mutationFn: (status: 'on_hold' | 'in_progress' | 'completed') =>
      status === 'completed' && finishStatus
        ? moveRecordNow(notebookDataClient, {
            recordId: e.id,
            status: finishStatus,
            reason: reason.trim() || t('projects.lifecycle.finishReason'),
          })
        : setExperimentStatus(notebookDataClient, {
            recordId: e.id,
            status,
            reason:
              reason.trim() ||
              (status === 'on_hold'
                ? t('projects.lifecycle.holdReason')
                : status === 'completed'
                  ? t('projects.lifecycle.finishReason')
                  : e.status === 'completed'
                    ? t('projects.lifecycle.reopenReason')
                    : t('projects.lifecycle.resumeReason')),
          }),
    onSuccess: async (_data, status) => {
      close()
      await refresh()
      toast(
        status === 'on_hold'
          ? t('projects.lifecycle.onHold')
          : status === 'completed'
            ? t('projects.lifecycle.finished')
            : e.status === 'completed'
              ? t('projects.lifecycle.reopened')
              : t('projects.lifecycle.resumed'),
      )
    },
    onError: (error) => toast.error(errorText(error)),
  })

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- The success path navigates to the run it just created, whose notebook reads itself; this header holds no cached notebook or work-item entry to invalidate.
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

  const move = useMutation({
    mutationFn: () =>
      moveExperimentToProject(notebookDataClient, {
        recordId: e.id,
        projectId: moveTo,
      }),
    onSuccess: async () => {
      close()
      await refresh()
      toast(t('projects.lifecycle.moved'))
    },
    onError: (error) => toast.error(errorText(error)),
  })

  const archive = useMutation({
    mutationFn: () => archiveExperiment(notebookDataClient, e.id),
    onSuccess: async () => {
      close()
      await refresh()
      undoToast(
        t('projects.lifecycle.archived'),
        () => restoreExperiment(notebookDataClient, e.id),
        () => void refresh(),
      )
    },
    onError: (error) => toast.error(errorText(error)),
  })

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

  return { start, hold, run, makeSeries, endSeries, move, archive, remove }
}

/** The header's own buttons: decisions for a reviewer, and the one next step. */
function LifecycleHeaderButtons({
  experiment,
  nextStep,
  reviewRevisionId,
  submitFromHere,
  holdPending,
  startPending,
  onStart,
  onHold,
}: {
  experiment: ExperimentRow
  nextStep: NextStep
  reviewRevisionId?: string
  submitFromHere: boolean
  holdPending: boolean
  startPending: boolean
  onStart: () => void
  onHold: (status: 'on_hold' | 'in_progress' | 'completed') => void
}) {
  const e = experiment
  const { primary, secondary } = nextStep

  // On the review page the side panel already offers the decisions, so a wide
  // header does not repeat them. A narrower screen keeps both here, since its panel
  // sits behind the Details button.
  const onReviewPage = useLocation({
    select: (location) => location.pathname.includes('/review/'),
  })

  const submitLink = (variant: 'primary' | 'secondary') => {
    // SAFETY: the notebook route declares no search schema for one-shot
    // commands; its page reads `reopen` from the raw search with
    // `reopenTaskFromSearch`, which is the only key this link sets.
    return (
      <Button
        variant={variant}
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
      {secondary.includes('submit') && submitFromHere
        ? submitLink('secondary')
        : null}
      {primary === 'start' ? (
        <Button
          variant="primary"
          icon="play"
          disabled={startPending}
          onClick={onStart}
        >
          {t('projects.lifecycle.start')}
        </Button>
      ) : null}
      {primary === 'finish' ? (
        <Button
          variant="primary"
          icon="check"
          disabled={holdPending}
          onClick={() => onHold('completed')}
        >
          {t('projects.lifecycle.finish')}
        </Button>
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
      <RecordMainActionsSlot />
    </>
  )
}

/** The actions menu: what the header's More button offers, by group. */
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

/** The menu's Manage group: favourites, the series and the record's own states. */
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

/** The dialogs the menu opens: hold, new run, dissolve, move, archive, delete. */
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
