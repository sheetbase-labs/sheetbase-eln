import { Link } from '@tanstack/react-router'
import { WorkflowStatusControl } from '#/components/record-page/workflow-status-control'
import { useRecordWorkflow } from '#/lib/use-record-workflow'

import { ObjectLink } from '#/components/ui/object-link'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/empty-state'
import { PageHeader } from '#/components/ui/layout'
import { Status } from '#/components/ui/status'
import type { TabsProps } from '#/components/ui/tabs'
import type { Crumb } from '#/components/ui/breadcrumb'
import type { RecordFact } from '#/components/record-page/record-page'
import { FavouriteToggle } from '#/components/favourites/favourite-toggle'
import { reportStatus } from '#/lib/reports'
import type { ReportDetail, ReportStatus } from '#/lib/reports'
import { t } from '#/copy'

import { REPORT_TABS } from './-report-tabs'
import type { ReportTab } from './-report-tabs'

function nextStatuses(status: ReportStatus): ReportStatus[] {
  switch (status) {
    case 'draft':
      return ['in_review']
    case 'in_review':
      return ['approved', 'draft']
    case 'approved':
    case 'published':
      return ['draft']
    default:
      return ['draft']
  }
}

const statusAction: Record<ReportStatus, string> = {
  draft: t('projects.reports.builder.reopen'),
  in_review: t('projects.reports.builder.sendForReview'),
  approved: t('projects.reports.builder.approve'),
  published: t('projects.reports.builder.approve'),
  archived: t('projects.reports.builder.archive'),
}

export function ReportActions({
  report,
  ready,
  generating,
  canGenerate,
  changing,
  onShare,
  onGenerate,
  onChangeStatus,
}: {
  report: ReportDetail
  ready: boolean
  generating: boolean
  canGenerate: boolean
  changing: boolean
  onShare: () => void
  onGenerate: () => void
  onChangeStatus: (status: ReportStatus) => void
}) {
  const ownWorkflow = useOwnReportWorkflow()

  return (
    <>
      <FavouriteToggle kind="record" objectId={report.recordId} />
      <Button icon="share" onClick={onShare}>
        {t('projects.reports.builder.shareWithClient')}
      </Button>
      {report.lockedAt === null && !ownWorkflow
        ? // SAFETY: a built-in report holds one of the built-in statuses; a lab's own workflow takes the other branch.
          nextStatuses(report.status as ReportStatus).map((next) => (
            <Button
              key={next}
              disabled={changing}
              onClick={() => onChangeStatus(next)}
            >
              {statusAction[next]}
            </Button>
          ))
        : null}
      <Button
        variant="primary"
        disabled={
          generating || report.sections.length === 0 || !ready || !canGenerate
        }
        title={
          canGenerate
            ? undefined
            : t('projects.reports.builder.generateNeedsEdit')
        }
        onClick={onGenerate}
      >
        {generating
          ? t('projects.reports.builder.generating')
          : t('projects.reports.builder.generate')}
      </Button>
    </>
  )
}

function useOwnReportWorkflow(): boolean {
  const workflow = useRecordWorkflow('report')

  return workflow.data ? workflow.data.source !== 'built_in' : false
}

/** The status, drawn by the lab's own workflow control when it has one. */
export function ReportStatusChip({
  report,
  canGenerate,
}: {
  report: ReportDetail
  canGenerate: boolean
}) {
  const ownWorkflow = useOwnReportWorkflow()
  const status = reportStatus(report.status)

  return (
    <span className="text-fg">
      {ownWorkflow ? (
        <WorkflowStatusControl
          record={{
            id: report.recordId,
            kind: 'report',
            status: report.status,
            lockedAt: report.lockedAt,
          }}
          canWrite={canGenerate}
        />
      ) : (
        <Status tone={status.tone}>{status.label}</Status>
      )}
    </span>
  )
}

export function reportFacts(report: ReportDetail): RecordFact[] {
  const facts: RecordFact[] = []

  if (report.projectTitle)
    facts.push({
      label: t('projects.reports.builder.project'),
      value: (
        <ObjectLink kind="project" id={report.projectId} mono={false}>
          {report.projectTitle}
        </ObjectLink>
      ),
    })

  if (report.subtitle)
    facts.push({
      label: '',
      value: report.subtitle,
    })

  return facts
}

export function reportTabs(report: ReportDetail, tab: ReportTab): TabsProps {
  return {
    mode: 'url',
    label: t('projects.reports.builder.tabsLabel'),
    value: tab,
    items: REPORT_TABS.map((key) => ({
      key,
      label: t(`projects.reports.builder.tabs.${key}`),
      count: key === 'build' ? report.sections.length : undefined,
      link: {
        search: { section: key === 'build' ? undefined : key },
      },
    })),
  }
}

export function reportTrail(report: ReportDetail): Crumb[] {
  return [
    {
      label: t('projects.reports.builder.back'),
      link: { to: '/reports' },
    },
    { label: report.identifier, mono: true },
  ]
}

export function ReportMissing({
  loading,
  failed,
}: {
  loading: boolean
  failed: boolean
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <PageHeader
        trail={[
          {
            label: t('projects.reports.builder.back'),
            link: { to: '/reports' },
          },
        ]}
        title={
          loading
            ? t('common.states.loading')
            : t('projects.reports.builder.notFound')
        }
      />
      {loading ? null : (
        <div className="px-4 py-4 md:px-6">
          <EmptyState
            icon="report"
            title={
              failed
                ? t('projects.reports.builder.loadFailed')
                : t('projects.reports.builder.notFound')
            }
            description={t('projects.reports.builder.notFoundBody')}
            action={
              <Button nativeButton={false} render={<Link to="/reports" />}>
                {t('projects.reports.builder.back')}
              </Button>
            }
          />
        </div>
      )}
    </div>
  )
}
