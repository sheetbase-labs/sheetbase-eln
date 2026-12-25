import { useState } from 'react'
import { statusIsInAny } from '#/lib/workflow-words'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { createFileRoute, redirect } from '@tanstack/react-router'

import { ShareWithClientDialog } from '#/components/client-sharing/share-with-client-dialog'
import {
  AddEvidenceDialog,
  AddTextDialog,
} from '#/components/reports/add-section-dialogs'
import { GeneratedReports } from '#/components/reports/generated-reports'
import { ReportDocument } from '#/components/reports/report-document'
import { RecordPage } from '#/components/record-page/record-page'
import { RecordUnavailablePage } from '#/components/ui/record-unavailable'
import { toast } from '#/components/ui/sonner'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  fetchReport,
  generateReport,
  isPermissionDenied,
  moveId,
  reportAccess,
  reorderSections,
  reportKeys,
  reportStatus,
  updateReport,
  validateReport,
} from '#/lib/reports'
import type { ReportStatus } from '#/lib/reports'
import { AddPluginSectionDialog } from '#/components/extensions/plugin-report-section-dialog'
import { usePluginPoints } from '#/components/extensions/use-plugin-points'
import { useRecentViewTracking } from '#/lib/recents'
import { useUserNames } from '#/lib/user-names'
import { fetchMyProjectPermissions } from '#/lib/workspace-access'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { t } from '#/copy'
import { z } from 'zod'

import { ReportActions, ReportMore, ReportStatusChip } from './-report-header'
import { reportFacts, reportTabs, reportTrail } from './-report-record'
import { ReportSide } from './-report-readiness'
import { ReportStateLines } from './-report-state'
import { ReportSections } from './-report-sections'
import { REPORT_TABS } from './-report-tabs'

const reportSearchSchema = z.object({
  section: z.enum(REPORT_TABS).optional().catch(undefined),
})

export const Route = createFileRoute('/reports/$reportId')({
  validateSearch: (search) => reportSearchSchema.parse(search),
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: ReportPage,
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

function ReportPage() {
  const { reportId } = Route.useParams()
  const { context } = Route.useRouteContext()
  const search = Route.useSearch()
  const tab = search.section ?? 'build'
  const queryClient = useQueryClient()
  const workspaceId = context.workspace?.id ?? ''
  const [textOpen, setTextOpen] = useState(false)
  const [evidenceOpen, setEvidenceOpen] = useState(false)
  const [pluginOpen, setPluginOpen] = useState(false)
  const pluginSections = usePluginPoints().reportSections
  const [shareOpen, setShareOpen] = useState(false)

  const query = useQuery({
    queryKey: reportKeys.detail(reportId),
    queryFn: () => fetchReport(notebookDataClient, reportId),
  })

  const report = query.data

  const { canEdit, canGenerate } = useReportAccess(report?.projectId)

  const names = useUserNames(report ? [report.createdByUserId] : [])
  useRecentViewTracking('record', report ? report.recordId : null)

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: reportKeys.detail(reportId) })

  const check = useMutation({
    mutationFn: () =>
      validateReport(notebookDataClient, {
        workspaceId,
        definitionId: report?.definitionId ?? '',
      }),
    onSuccess: () => void refresh(),
    onError: (error: Error) =>
      toast.error(
        isPermissionDenied(error)
          ? t('projects.reports.builder.checkDenied')
          : t('projects.reports.builder.checkFailed'),
      ),
  })

  const generate = useMutation({
    mutationFn: () =>
      generateReport(notebookDataClient, {
        workspaceId,
        definitionId: report?.definitionId ?? '',
      }),
    onSuccess: () => {
      toast(t('projects.reports.builder.generatedToast'))
      void queryClient.invalidateQueries({
        queryKey: reportKeys.generations(report?.definitionId ?? ''),
      })
      void queryClient.invalidateQueries({ queryKey: reportKeys.list })
    },
    onError: (error: Error) =>
      toast.error(
        isPermissionDenied(error)
          ? t('projects.reports.builder.generateDenied')
          : t('projects.reports.builder.generateFailed'),
      ),
  })

  const move = useMutation({
    mutationFn: (input: { id: string; direction: -1 | 1 }) =>
      reorderSections(notebookDataClient, {
        workspaceId,
        definitionId: report?.definitionId ?? '',
        sectionIds: moveId(
          (report?.sections ?? []).map((s) => s.id),
          input.id,
          input.direction,
        ),
      }),
    onSuccess: () => void refresh(),
    onError: () => toast.error(t('projects.reports.section.moveFailed')),
  })

  const changeStatus = useMutation({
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
      void refresh()
      void queryClient.invalidateQueries({ queryKey: reportKeys.list })
    },
    onError: (error: Error) =>
      toast.error(
        isPermissionDenied(error)
          ? t('projects.reports.builder.statusDenied')
          : t('projects.reports.builder.statusFailed'),
      ),
  })

  if (!report) {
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
  }

  const locked = report.lockedAt !== null

  const editable =
    !locked &&
    statusIsInAny('report', report.status, ['not_started', 'active'], ['draft'])

  const readiness = (() => {
    const counts = { valid: 0, stale: 0, missing: 0 }

    for (const s of report.sections) {
      if (s.sourceType === 'free_text') continue

      if (s.validationStatus === 'stale') counts.stale += 1
      else if (s.validationStatus === 'missing_source') counts.missing += 1
      else counts.valid += 1
    }

    return counts
  })()

  const attention = readiness.stale + readiness.missing
  const ready = report.sections.length > 0 && attention === 0

  return (
    <RecordPage
      recordId={report.recordId}
      trail={reportTrail(report)}
      title={report.title}
      identifier={report.identifier}
      statusSlot={
        <ReportStatusChip report={report} canGenerate={canGenerate} />
      }
      facts={reportFacts(report)}
      actions={
        <ReportActions
          report={report}
          ready={ready}
          generating={generate.isPending}
          canGenerate={canGenerate}
          changing={changeStatus.isPending}
          onGenerate={() => generate.mutate()}
          onChangeStatus={(next) => changeStatus.mutate(next)}
        />
      }
      favourite={{ kind: 'record', objectId: report.recordId }}
      more={
        <ReportMore
          report={report}
          changing={changeStatus.isPending}
          onShare={() => setShareOpen(true)}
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
      tabs={reportTabs(report, tab)}
      sideLabel={t('projects.reports.builder.details')}
      side={
        <ReportSide
          report={report}
          readiness={readiness}
          ready={ready}
          userLabel={names.userLabel}
          checking={check.isPending}
          onCheck={() => check.mutate()}
        />
      }
      overlays={
        <>
          <AddTextDialog
            open={textOpen}
            onOpenChange={setTextOpen}
            recordId={report.recordId}
            definitionId={report.definitionId}
            workspaceId={workspaceId}
          />
          <AddPluginSectionDialog
            open={pluginOpen}
            onOpenChange={setPluginOpen}
            recordId={report.recordId}
            definitionId={report.definitionId}
            workspaceId={workspaceId}
            projectId={report.projectId}
          />
          <AddEvidenceDialog
            open={evidenceOpen}
            onOpenChange={setEvidenceOpen}
            recordId={report.recordId}
            definitionId={report.definitionId}
            workspaceId={workspaceId}
            projectId={report.projectId}
          />
          {shareOpen ? (
            <ShareWithClientDialog
              open={shareOpen}
              onOpenChange={setShareOpen}
              recordId={report.recordId}
            />
          ) : null}
        </>
      }
    >
      {tab === 'build' ? (
        <ReportSections
          report={report}
          workspaceId={workspaceId}
          editable={editable}
          showPluginButton={pluginSections.length > 0}
          onMove={(id, direction) => move.mutate({ id, direction })}
          onAddText={() => setTextOpen(true)}
          onAddEvidence={() => setEvidenceOpen(true)}
          onAddPlugin={() => setPluginOpen(true)}
        />
      ) : tab === 'preview' ? (
        <ReportDocument report={report} />
      ) : (
        <GeneratedReports definitionId={report.definitionId} />
      )}
    </RecordPage>
  )
}
