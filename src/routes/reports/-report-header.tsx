import { Link } from '@tanstack/react-router'
import { WorkflowStatusControl } from '#/components/record-page/workflow-status-control'
import { useRecordWorkflow } from '#/lib/use-record-workflow'

import { Button } from '#/components/ui/button'
import { DropdownMenuItem } from '#/components/ui/dropdown-menu'
import { EmptyState } from '#/components/ui/empty-state'
import { PageHeader } from '#/components/ui/layout'
import { Status } from '#/components/ui/status'
import { reportStatus } from '#/lib/reports'
import type { ReportDetail, ReportStatus } from '#/lib/reports'
import { t } from '#/copy'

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
  onGenerate,
  onChangeStatus,
}: {
  report: ReportDetail
  ready: boolean
  generating: boolean
  canGenerate: boolean
  changing: boolean
  onGenerate: () => void
  onChangeStatus: (status: ReportStatus) => void
}) {
  const ownWorkflow = useOwnReportWorkflow()

  return (
    <>
      {report.lockedAt === null && !ownWorkflow
        ? // SAFETY: a built-in report holds one of the built-in statuses; a lab's own workflow takes the other branch.
          nextStatuses(report.status as ReportStatus).map((next) => (
            <Button
              key={next}
              // A phone's row has no room for it, so the menu has it there.
              className={next === 'draft' ? 'max-md:hidden' : undefined}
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
        {generating ? (
          t('projects.reports.builder.generating')
        ) : (
          <>
            <span className="max-md:hidden">
              {t('projects.reports.builder.generate')}
            </span>
            <span className="md:hidden">
              {t('projects.reports.builder.generateShort')}
            </span>
          </>
        )}
      </Button>
    </>
  )
}

/** Rarer actions, kept out of the header's button row. */
export function ReportMore({
  report,
  changing,
  onShare,
  onChangeStatus,
}: {
  report: ReportDetail
  changing: boolean
  onShare: () => void
  onChangeStatus: (status: ReportStatus) => void
}) {
  const ownWorkflow = useOwnReportWorkflow()

  const reopens =
    report.lockedAt === null && !ownWorkflow && report.status !== 'draft'

  return (
    <>
      {reopens ? (
        <DropdownMenuItem
          icon="undo"
          className="md:hidden"
          disabled={changing}
          onClick={() => onChangeStatus('draft')}
        >
          {statusAction.draft}
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuItem icon="share" onClick={onShare}>
        {t('projects.reports.builder.shareWithClient')}
      </DropdownMenuItem>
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
