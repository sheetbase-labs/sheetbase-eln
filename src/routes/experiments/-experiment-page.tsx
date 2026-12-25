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

  const plateRunCount = useExperimentPlateRunCount(expId)
  const queryClient = useQueryClient()

  // Drawn from the shared store, so a change shows before the server answers.
  const e = useInstantRow(experimentEntity, record.data) ?? undefined

  // A rename in the title field shows in the pane title at once.
  const shownTitle = useShownTitle(titleOfRow(e))

  // The viewer's own name is known at once, so a record they just made shows
  // them as owner before the server's name lookup answers.
  const { userLabel } = useUserNames(
    [e?.created_by_user_id, e?.reviewer_user_id].filter((id): id is string =>
      Boolean(id),
    ),
    { id: context.user.id, name: context.user.name },
  )

  const { regulated } = useRegulatedLab(e?.workspace_id)
  const workflow = useRecordWorkflow('experiment')

  const review = useQuery({
    queryKey: notebookQueryKeys.review(expId),
    queryFn: () => fetchNotebookReviewContext(notebookDataClient, expId),
    enabled: statusIsIn('experiment', e?.status ?? '', 'in_review', [
      'in_review',
    ]),
  })

  const userId = context.user.id

  const independentReview = useIndependentReviewRequired(
    e?.workspace_id,
    e?.project_id,
  )

  const assigned =
    e?.reviewer_user_id === userId ||
    Boolean(
      review.data?.submission?.assigned_reviewer_user_ids.includes(userId),
    )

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

  const project = useQuery({
    queryKey: ['ui-port', 'experiment-project', e?.project_id ?? ''],
    queryFn: () =>
      e?.project_id
        ? fetchProject(notebookDataClient, e.project_id)
        : Promise.resolve(null),
    enabled: Boolean(e?.project_id),
  })

  if (!e) return <ExperimentUnavailable record={record} />

  const rows = links.data ?? []

  const protocolLink = rows.find(
    (l) => l.link_type === 'protocol' && l.target_record_id,
  )

  const reviewerName = e.reviewer_user_id ? userLabel(e.reviewer_user_id) : null

  const waitingNames = (
    review.data?.submission?.assigned_reviewer_user_ids ?? []
  )
    .filter((id) => id !== userId)
    .map((id) => userLabel(id))

  const needsSomeoneElse = submissionNeedingSomeoneElse({
    submission: review.data?.submission ?? null,
    regulated: independentReview.regulated,
    authorId: e.created_by_user_id,
  })

  const runningDay = experimentRunningDay({
    status: e.status,
    startedAt: e.created_at,
    parts: partsQuery.data ?? [],
  })

  return (
    <RecordActionsProvider
      reviewing={nextStep.reviewing}
      submitVariant={nextStep.primary === 'submit' ? 'primary' : 'secondary'}
      submitInPhoneMenu={nextStep.primary !== 'submit'}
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
        facts={experimentFacts({
          experiment: e,
          ownerName: userLabel(e.created_by_user_id),
          reviewerName,
          viewerId: userId,
          protocolLink,
        })}
        marks={runningDay ? <span>{runningDay}</span> : null}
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
            inReview={statusIsIn('experiment', e.status, 'in_review', [
              'in_review',
            ])}
            ownerName={userLabel(e.created_by_user_id)}
            isAuthor={e.created_by_user_id === userId}
            submittedAt={review.data?.submission?.submitted_at}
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
        tabs={experimentTabs({
          expId: e.id,
          seriesHead: Boolean(seriesHead.data),
          links: rows,
          plateRunCount,
          status: e.status,
        })}
      >
        <Outlet />
      </RecordPage>
    </RecordActionsProvider>
  )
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
