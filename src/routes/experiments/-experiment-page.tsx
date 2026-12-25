import type { ExperimentRecordRow } from './-experiment-data'
import {
  reviewsThisRecord,
  submissionNeedingSomeoneElse,
  useIndependentReviewRequired,
} from '#/lib/independent-review'
import { Outlet, getRouteApi } from '@tanstack/react-router'
import { useProjectEditable } from '#/lib/use-project-editable'
import { useInstantRow } from '#/lib/instant'
import { experimentEntity } from './-experiment-instant'
import { customFinish } from '#/lib/record-workflows'
import { useRecordWorkflow } from '#/lib/use-record-workflow'
import { statusIsIn } from '#/lib/workflow-words'
import { TitleSkeleton } from '#/components/ui/page-skeleton'
import { RecordUnavailable } from '#/components/ui/record-unavailable'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { WorkflowStatusControl } from '#/components/record-page/workflow-status-control'

import { PageHeader } from '#/components/ui/layout'
import { experimentNextStep } from '#/components/experiments/next-step'
import { SeriesBar } from '#/components/experiments/series-bar'
import { RecordPage } from '#/components/record-page/record-page'
import { useIsSeriesHead } from '#/lib/experiment-series'
import { useRegulatedLab } from '#/lib/regulated-lab'
import { useRecordParts } from '#/components/notebook/use-record-parts'
import {
  fetchNotebookReviewContext,
  notebookReviewRevisionId,
} from '#/lib/notebook-experience'
import {
  fetchProject,
  notebookDataClient,
  notebookQueryKeys,
} from '#/lib/notebook-data'
import { useUserNames } from '#/lib/user-names'
import { t } from '#/copy'
import { titleOfRow, useShownTitle } from '../records/$recordId/-record-title'
import { useReportFrozen } from '#/components/workspace/workspace-navigation'
import { hasCapability } from '#/lib/capability'
import { RecordActionsProvider } from '#/components/notebook/record-actions'
import {
  PhoneChecklistProvider,
  usePhoneChecklistState,
} from '#/components/notebook/phone-checklist-place'
import type { PhoneChecklist } from '#/components/notebook/phone-checklist-place'

import {
  experimentQueryKeys,
  experimentFrozenReason,
  experimentRunningDay,
  experimentStatusFor,
  useExperimentLinks,
  useExperimentPlateRunCount,
  useExperimentRecord,
} from './-experiment-data'
import {
  ExperimentActions,
  ExperimentStateLine,
  ExperimentTitle,
} from './-experiment-header'
import {
  experimentFacts,
  experimentTabs,
  experimentTrail,
  experimentUnavailableTrail,
} from './-experiment-facts'

const Route = getRouteApi('/experiments/$expId')

// The role allows it and the project is open to this person: an archived
// project refuses every write, so none is offered.
function useCanWriteExperiment(
  role: Parameters<typeof hasCapability>[0],
  projectId: string | null | undefined,
): boolean {
  const projectEditable = useProjectEditable(projectId)

  return hasCapability(role, 'record.create') && projectEditable
}

/**
 * On a phone's checklist, submitting and finishing come after the steps and
 * wait quietly while some are left. Everything else comes before the steps.
 */
function actionsWithChecklist(
  primary: ReturnType<typeof experimentNextStep>['primary'],
  checklist: PhoneChecklist,
) {
  const submits = primary === 'submit'
  const endsRun = submits || primary === 'finish'
  const stepsLeft = checklist.open && checklist.done < checklist.total

  return {
    first: !endsRun,
    submitVariant: submits && !stepsLeft ? 'primary' : 'secondary',
    submitInPhoneMenu: checklist.open ? !endsRun : !submits,
  } as const
}

function ExperimentMarks({
  runningDay,
  checklist,
}: {
  runningDay: React.ReactNode
  checklist: PhoneChecklist
}) {
  return (
    <>
      {runningDay ? <span>{runningDay}</span> : null}
      {checklist.open && checklist.total > 0 ? (
        <span className="tabular-nums">
          {t('notebook.stepList.doneOf', {
            done: String(checklist.done),
            total: String(checklist.total),
          })}
        </span>
      ) : null}
    </>
  )
}

export function ExperimentLayout() {
  const { expId } = Route.useParams()
  const { context } = Route.useRouteContext()

  const record = useExperimentRecord(expId)

  const canWrite = useCanWriteExperiment(
    context.workspace?.role,
    record.data?.project_id,
  )

  const links = useExperimentLinks(expId)
  const seriesHead = useIsSeriesHead(expId)
  const partsQuery = useRecordParts(expId)

  const checklist = usePhoneChecklistState(expId)

  const plateRunCount = useExperimentPlateRunCount(expId)
  const queryClient = useQueryClient()

  // Drawn from the shared store, so a change shows before the server answers.
  const e = useInstantRow(experimentEntity, record.data) ?? undefined

  // A rename in the title field shows in the pane title at once.
  const shownTitle = useShownTitle(titleOfRow(e))

  const review = useQuery({
    queryKey: notebookQueryKeys.review(expId),
    queryFn: () => fetchNotebookReviewContext(notebookDataClient, expId),
    enabled: statusIsIn('experiment', e?.status ?? '', 'in_review', [
      'in_review',
    ]),
  })

  const submission = review.data?.submission ?? null

  // The viewer's own name is known at once, so a record they just made shows
  // them as owner before the server's name lookup answers.
  const { userLabel } = useUserNames(peopleOnPage(e, submission), {
    id: context.user.id,
    name: context.user.name,
  })

  const { regulated } = useRegulatedLab(e?.workspace_id)
  const workflow = useRecordWorkflow('experiment')

  const userId = context.user.id

  const independentReview = useIndependentReviewRequired(
    e?.workspace_id,
    e?.project_id,
  )

  const assigned =
    e?.reviewer_user_id === userId ||
    Boolean(submission?.assigned_reviewer_user_ids.includes(userId))

  const nextStep = experimentNextStep({
    status: e?.status ?? '',
    locked: Boolean(e?.locked_at),
    archived: Boolean(e?.archived_at),
    canWrite,
    regulated,
    isReviewer: reviewsThisRecord({
      assigned,
      isAuthor: e?.created_by_user_id === userId,
      independence: independentReview,
    }),
    custom: customFinish(workflow.data),
  })

  const reviewRevisionId = notebookReviewRevisionId({
    lockedByRevisionId: null,
    review: review.data,
  })

  useReportFrozen(
    experimentFrozenReason({
      reviewing: nextStep.reviewing,
      status: e?.status,
      lockedAt: e?.locked_at,
    }),
  )

  const project = useExperimentProject(e?.project_id)

  if (!e) return <ExperimentUnavailable record={record} />

  const rows = links.data ?? []

  const protocolLink = rows.find(
    (l) => l.link_type === 'protocol' && l.target_record_id,
  )

  const reviewerName = e.reviewer_user_id ? userLabel(e.reviewer_user_id) : null

  const waitingNames = (submission?.assigned_reviewer_user_ids ?? [])
    .filter((id) => id !== userId)
    .map((id) => userLabel(id))

  const needsSomeoneElse = submissionNeedingSomeoneElse({
    submission,
    regulated: independentReview.regulated,
    authorId: e.created_by_user_id,
  })

  const inReview = statusIsIn('experiment', e.status, 'in_review', [
    'in_review',
  ])

  const runningDay = experimentRunningDay({
    status: e.status,
    startedAt: e.created_at,
    parts: partsQuery.data ?? [],
  })

  const tabs = experimentTabs({
    expId: e.id,
    seriesHead: Boolean(seriesHead.data),
    links: rows,
    plateRunCount,
    status: e.status,
  })

  const actions = actionsWithChecklist(nextStep.primary, checklist)

  return (
    <PhoneChecklistProvider
      checklist={checklist}
      actionsFirst={actions.first}
      pages={tabs.items.slice(1)}
    >
      <RecordActionsProvider
        underReview={nextStep.reviewing || inReview}
        submitVariant={actions.submitVariant}
        submitInPhoneMenu={actions.submitInPhoneMenu}
      >
        <RecordPage
          recordId={e.id}
          compact
          fill
          trail={experimentTrail(e, project.data?.title, project.isPending)}
          title={<ExperimentTitle experiment={e} />}
          paneTitle={shownTitle}
          identifier={e.identifier}
          status={experimentStatusFor(e.status)}
          statusSlot={
            <WorkflowStatusControl
              record={{
                id: e.id,
                kind: 'experiment',
                status: e.status,
                lockedAt: e.locked_at,
                archivedAt: e.archived_at,
              }}
              canWrite={canWrite}
            />
          }
          facts={
            checklist.open
              ? []
              : experimentFacts({
                  experiment: e,
                  ownerName: userLabel(e.created_by_user_id),
                  reviewerName,
                  viewerId: userId,
                  protocolLink,
                })
          }
          marks={
            <ExperimentMarks runningDay={runningDay} checklist={checklist} />
          }
          actionsOwnMenu
          actions={
            <ExperimentActions
              experiment={e}
              canWrite={canWrite}
              nextStep={nextStep}
              reviewRevisionId={reviewRevisionId}
              workspaceId={context.workspace?.id ?? ''}
            />
          }
          stateLine={
            <ExperimentStateLine
              reviewing={nextStep.reviewing}
              inReview={inReview}
              isAuthor={e.created_by_user_id === userId}
              submission={submission}
              {...submitterOf(submission, userLabel, userId)}
              revisionId={reviewRevisionId}
              waitingNames={waitingNames}
              needsSomeoneElse={needsSomeoneElse}
              locked={experimentLock(
                e,
                canWrite,
                () =>
                  void queryClient.invalidateQueries({
                    queryKey: experimentQueryKeys.record(e.id),
                  }),
              )}
            />
          }
          aboveTabs={<SeriesBar recordId={e.id} placement="header" />}
          tabs={checklist.open ? undefined : tabs}
        >
          <Outlet />
        </RecordPage>
      </RecordActionsProvider>
    </PhoneChecklistProvider>
  )
}

function useExperimentProject(projectId: string | null | undefined) {
  return useQuery({
    queryKey: ['ui-port', 'experiment-project', projectId ?? ''],
    queryFn: () =>
      projectId
        ? fetchProject(notebookDataClient, projectId)
        : Promise.resolve(null),
    enabled: Boolean(projectId),
  })
}

type Submission = NonNullable<
  Awaited<ReturnType<typeof fetchNotebookReviewContext>>['submission']
>

function peopleOnPage(
  e: ExperimentRecordRow | undefined,
  submission: Submission | null,
): string[] {
  return [
    e?.created_by_user_id,
    e?.reviewer_user_id,
    submission?.submitted_by_user_id,
    ...(submission?.assigned_reviewer_user_ids ?? []),
  ].filter((id): id is string => Boolean(id))
}

function submitterOf(
  submission: Submission | null,
  userLabel: (userId: string) => string,
  viewerId: string,
) {
  const id = submission?.submitted_by_user_id

  return {
    submitterName: id ? userLabel(id) : '',
    isSubmitter: id === viewerId,
  }
}

function experimentLock(
  e: { id: string; locked_at: string | null; archived_at: string | null },
  canWrite: boolean,
  onAmended: () => void,
): React.ComponentProps<typeof ExperimentStateLine>['locked'] {
  if (!e.locked_at) return null

  return {
    recordId: e.id,
    lockedAt: e.locked_at,
    canAmend: canWrite && !e.archived_at,
    onAmended,
  }
}

function ExperimentUnavailable({
  record,
}: {
  record: ReturnType<typeof useExperimentRecord>
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <PageHeader
        trail={experimentUnavailableTrail(record.isLoading)}
        title={
          record.isLoading ? (
            <TitleSkeleton label={t('projects.experimentPage.loading')} />
          ) : (
            t('projects.experimentPage.notFound')
          )
        }
      />
      <RecordUnavailable
        query={record}
        what={t('settings.uiKit.recordUnavailable.experiment')}
        back={{
          to: '/experiments',
          label: t('settings.uiKit.recordUnavailable.backToExperiments'),
        }}
      />
    </div>
  )
}
