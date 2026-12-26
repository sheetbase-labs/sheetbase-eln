import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createFileRoute,
  redirect,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router'

import { CollaborationRoom } from '#/components/collaboration/collaboration-room'
import { safeBuildRoomId } from '#/components/collaboration/collaboration-room-id'
import { useCollaborationEnabled } from '#/lib/collaboration/collaboration-enabled'
import { ShareWithClientDialog } from '#/components/client-sharing/share-with-client-dialog'
import { AddPluginSectionDialog } from '#/components/extensions/plugin-report-section-dialog'
import { usePluginPoints } from '#/components/extensions/use-plugin-points'
import { RecordPage } from '#/components/record-page/record-page'
import { CompareDialog } from '#/components/reports/compare-dialog'
import { ReportDocument } from '#/components/reports/report-document'
import type { ReportEditing } from '#/components/reports/report-document'
import { useReportDownload } from '#/components/reports/use-report-download'
import { useReportEdits } from '#/components/reports/use-report-edits'
import type { ReportEdits } from '#/components/reports/use-report-edits'
import { RecordUnavailablePage } from '#/components/ui/record-unavailable'
import { toast } from '#/components/ui/sonner'
import { notebookDataClient } from '#/lib/notebook-data'
import { useRecentViewTracking } from '#/lib/recents'
import { reportBlocks, reportRecord } from '#/lib/report-blocks'
import { fetchQuotedEvidence, quotedRecordIds } from '#/lib/report-evidence'
import {
  fetchReport,
  isPermissionDenied,
  reportAccess,
  reportKeys,
  reportStatus,
  updateReport,
} from '#/lib/reports'
import type { ReportDetail, ReportSection, ReportStatus } from '#/lib/reports'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { useUserNames } from '#/lib/user-names'
import { statusIsInAny } from '#/lib/workflow-words'
import { fetchMyProjectPermissions } from '#/lib/workspace-access'
import { t } from '#/copy'

import { useNotebookOutline } from '../records/$recordId/-notebook-page-outline'
import { ReportActions, ReportMore, ReportStatusChip } from './-report-header'
import { ReportOwner, ReportTitle } from './-report-record'
import { reportTrail } from './-report-trail'
import { ReportSide } from './-report-side'
import type { ReportSideTab } from './-report-side'
import { ReportStateLines } from './-report-state'

export const Route = createFileRoute('/reports/$reportId')({
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: ReportRoute,
})

function useReportAccess(projectId: string | null | undefined) {
  const permissions = useQuery({
    queryKey: ['project-permissions', 'mine'],
    queryFn: () => fetchMyProjectPermissions(notebookDataClient),
    staleTime: 60_000,
  })

  return reportAccess(
    projectId && permissions.data ? permissions.data.get(projectId) : undefined,
  )
}

function useChangeStatus(
  report: ReportDetail | null | undefined,
  workspaceId: string,
) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (status: ReportStatus) =>
      updateReport(notebookDataClient, {
        workspaceId,
        definitionId: report?.definitionId ?? '',
        status,
      }),
    onSuccess: (_d, status) => {
      toast(
        t('projects.reports.builder.statusChanged', {
          status: reportStatus(status).label.toLowerCase(),
        }),
      )
      void queryClient.invalidateQueries({
        queryKey: reportKeys.detail(report?.recordId ?? ''),
      })
      void queryClient.invalidateQueries({ queryKey: reportKeys.list })
    },
    onError: (error: Error) =>
      toast.error(
        isPermissionDenied(error)
          ? t('projects.reports.builder.statusDenied')
          : t('projects.reports.builder.statusFailed'),
      ),
  })
}

/** The latest version of everything the report quotes, to offer a newer one. */
function useLatestEvidence(report: ReportDetail, enabled: boolean) {
  const ids = quotedRecordIds(report.sections)

  const quoted = useQuery({
    queryKey: [...reportKeys.evidence(report.projectId), 'quoted', ids],
    enabled: enabled && ids.length > 0,
    staleTime: 30_000,
    queryFn: () => fetchQuotedEvidence(notebookDataClient, ids),
  })

  return new Map((quoted.data ?? []).map((record) => [record.id, record]))
}

function ReportRoute() {
  const { reportId } = Route.useParams()

  // A pane that moves to another report starts afresh.
  return <ReportPage key={reportId} reportId={reportId} />
}

function ReportPage({ reportId }: { reportId: string }) {
  const { context } = Route.useRouteContext()

  const query = useQuery({
    queryKey: reportKeys.detail(reportId),
    queryFn: () => fetchReport(notebookDataClient, reportId),
  })

  if (!query.data)
    return (
      <RecordUnavailablePage
        trail={[
          {
            label: t('projects.reports.builder.back'),
            link: { to: '/reports' },
          },
        ]}
        loading={t('common.states.loading')}
        missing={t('projects.reports.builder.notFound')}
        query={query}
        what={t('settings.uiKit.recordUnavailable.report')}
        back={{
          to: '/reports',
          label: t('settings.uiKit.recordUnavailable.backToReports'),
        }}
      />
    )

  return (
    <LoadedReport
      report={query.data}
      workspaceId={context.workspace?.id ?? ''}
      role={context.workspace?.role}
      user={context.user}
    />
  )
}

interface Comparing {
  index: number
  section: ReportSection | null
}

function LoadedReport({
  report,
  workspaceId,
  role,
  user,
}: {
  report: ReportDetail
  workspaceId: string
  role: string | undefined
  user: { id: string; name: string }
}) {
  const [comparing, setComparing] = useState<Comparing | null>(null)
  const [pluginAt, setPluginAt] = useState<number | null>(null)
  const [sharing, setSharing] = useState(false)
  const [sideOpen, setSideOpen] = useState(false)
  const [sideTab, setSideTab] = useState<ReportSideTab>('results')
  const pluginSections = usePluginPoints().reportSections

  const { canEdit, canGenerate } = useReportAccess(report.projectId)
  const names = useUserNames([report.createdByUserId], user)
  useRecentViewTracking('record', report.recordId)

  const edits = useReportEdits(report, workspaceId)
  const downloads = useReportDownload(report, workspaceId, canGenerate)
  const changeStatus = useChangeStatus(report, workspaceId)

  const locked = report.lockedAt !== null

  const editable =
    canEdit &&
    !locked &&
    statusIsInAny('report', report.status, ['not_started', 'active'], ['draft'])

  const latest = useLatestEvidence(report, editable)
  const hash = useRouterState({ select: (state) => state.location.hash })
  const navigate = useNavigate()
  const record = useMemo(() => reportRecord(report), [report])

  const blocks = useMemo(
    () => reportBlocks(report.recordId, report.sections),
    [report.recordId, report.sections],
  )

  const outline = useNotebookOutline({
    recordId: report.recordId,
    historicalRevisionId: undefined,
    canvasBlocks: blocks,
  })

  const roomId = useCollaborationEnabled()
    ? safeBuildRoomId(workspaceId, 'record', report.recordId)
    : null

  const editing: ReportEditing | null = editable
    ? {
        edits,
        latest,
        pickResult: (index) => {
          edits.setInsertAt(index < report.sections.length ? index : null)
          setSideTab('results')
          setSideOpen(true)
        },
        compare: (index, section) => setComparing({ index, section }),
        addPlugin: pluginSections.length > 0 ? setPluginAt : null,
      }
    : null

  return (
    <RecordPage
      recordId={report.recordId}
      trail={reportTrail(report)}
      compact
      fill
      title={<ReportTitle report={report} edits={editable ? edits : null} />}
      paneTitle={report.title}
      identifier={report.identifier}
      statusSlot={
        <ReportStatusChip report={report} canGenerate={canGenerate} />
      }
      facts={[
        {
          label: t('projects.reports.builder.owner'),
          value: (
            <ReportOwner
              report={report}
              name={names.userLabel(report.createdByUserId)}
            />
          ),
        },
      ]}
      actions={
        <ReportActions
          report={report}
          downloads={downloads}
          canEdit={canEdit}
          changing={changeStatus.isPending}
          onChangeStatus={(next) => changeStatus.mutate(next)}
        />
      }
      favourite={{ kind: 'record', objectId: report.recordId }}
      more={
        <ReportMore
          report={report}
          canEdit={canEdit}
          changing={changeStatus.isPending}
          onShare={() => setSharing(true)}
          onChangeStatus={(next) => changeStatus.mutate(next)}
        />
      }
      detailsInPhoneMenu
      stateLine={
        locked || !canEdit ? (
          <ReportStateLines
            locked={locked}
            canEdit={canEdit}
            canGenerate={canGenerate}
          />
        ) : null
      }
      sideLabel={
        editable
          ? t('projects.reports.results.panel')
          : t('projects.reports.builder.details')
      }
      sideTabbed
      sideOpen={sideOpen}
      onSideOpenChange={setSideOpen}
      sideAddButton={
        editing
          ? {
              label: t('projects.reports.results.open'),
              onOpen: () => editing.pickResult(report.sections.length),
            }
          : undefined
      }
      side={
        <ReportSide
          report={report}
          blocks={blocks}
          outline={outline.outlineControls}
          copies={downloads.copies}
          edits={editable ? edits : null}
          tab={sideTab}
          onTabChange={setSideTab}
          user={user}
        />
      }
      overlays={
        <ReportDialogs
          report={report}
          edits={edits}
          comparing={comparing}
          onComparing={setComparing}
          pluginAt={pluginAt}
          onPluginAt={setPluginAt}
          sharing={sharing}
          onSharing={setSharing}
        />
      }
    >
      <CollaborationRoom roomId={roomId}>
        <article
          aria-label={report.title}
          className="min-w-0 flex-1 overflow-y-auto px-4 pt-3 pb-16 md:px-6 lg:pl-10"
        >
          <ReportDocument
            record={record}
            sections={report.sections}
            editing={editing}
            initialBlockHash={hash}
            onBlockHashChange={(next) =>
              void navigate({
                hash: next,
                search: true,
                replace: true,
                resetScroll: false,
                hashScrollIntoView: false,
                ignoreBlocker: true,
              })
            }
            collapsedSections={outline.collapsedSections}
            onToggleSection={outline.outlineControls.onToggleSection}
            collaborationWorkspaceId={workspaceId}
            collaborationRole={role}
            onUnsavedWorkChange={outline.setHasUnsavedWork}
          />
        </article>
      </CollaborationRoom>
    </RecordPage>
  )
}

function ReportDialogs({
  report,
  edits,
  comparing,
  onComparing,
  pluginAt,
  onPluginAt,
  sharing,
  onSharing,
}: {
  report: ReportDetail
  edits: ReportEdits
  comparing: Comparing | null
  onComparing: (next: Comparing | null) => void
  pluginAt: number | null
  onPluginAt: (next: number | null) => void
  sharing: boolean
  onSharing: (next: boolean) => void
}) {
  return (
    <>
      <AddPluginSectionDialog
        open={pluginAt !== null}
        onOpenChange={(open) => (open ? undefined : onPluginAt(null))}
        recordId={report.recordId}
        definitionId={report.definitionId}
        projectId={report.projectId}
        onAdd={(section) => edits.addWritten(section, pluginAt)}
      />
      {comparing ? (
        <CompareDialog
          projectId={report.projectId}
          chosen={(comparing.section?.sourceRef.comparison ?? []).map(
            (version) => version.recordId,
          )}
          onClose={() => onComparing(null)}
          onCompare={(recordIds) =>
            edits.compare(comparing.section, recordIds, comparing.index)
          }
        />
      ) : null}
      {sharing ? (
        <ShareWithClientDialog
          open
          onOpenChange={onSharing}
          recordId={report.recordId}
        />
      ) : null}
    </>
  )
}
