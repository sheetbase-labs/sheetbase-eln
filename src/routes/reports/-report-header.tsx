import { WorkflowStatusControl } from '#/components/record-page/workflow-status-control'
import { useRecordWorkflow } from '#/lib/use-record-workflow'

import { DownloadMenu } from '#/components/reports/download-menu'
import type { useReportDownload } from '#/components/reports/use-report-download'
import { Button } from '#/components/ui/button'
import { DropdownMenuItem } from '#/components/ui/dropdown-menu'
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
  downloads,
  canEdit,
  changing,
  onChangeStatus,
}: {
  report: ReportDetail
  downloads: Pick<
    ReturnType<typeof useReportDownload>,
    'available' | 'pending' | 'download'
  >
  canEdit: boolean
  changing: boolean
  onChangeStatus: (status: ReportStatus) => void
}) {
  const ownWorkflow = useOwnReportWorkflow()
  const empty = report.sections.length === 0

  // One button is the page's main one: the next step, then the download.
  const nextStep =
    canEdit &&
    report.lockedAt === null &&
    !ownWorkflow &&
    (report.status === 'draft' || report.status === 'in_review')

  return (
    <>
      {canEdit && report.lockedAt === null && !ownWorkflow
        ? // SAFETY: a built-in report holds one of the built-in statuses; a lab's own workflow takes the other branch.
          nextStatuses(report.status as ReportStatus).map((next) => (
            <Button
              key={next}
              variant={next === 'draft' ? 'secondary' : 'primary'}
              // A phone's row has no room for it, so the menu has it there.
              className={next === 'draft' ? 'max-md:hidden' : undefined}
              disabled={changing}
              onClick={() => onChangeStatus(next)}
            >
              {next === 'in_review' ? (
                <>
                  <span className="max-md:hidden">{statusAction[next]}</span>
                  <span className="md:hidden">
                    {t('common.actions.submit')}
                  </span>
                </>
              ) : (
                statusAction[next]
              )}
            </Button>
          ))
        : null}
      <DownloadMenu
        pending={downloads.pending}
        onDownload={downloads.download}
        trigger={{
          variant: nextStep ? 'secondary' : 'primary',
          disabled: empty || !downloads.available,
          title: empty
            ? t('projects.reports.download.empty')
            : downloads.available
              ? undefined
              : t('projects.reports.download.denied'),
        }}
      />
    </>
  )
}

/** Rarer actions, kept out of the header's button row. */
export function ReportMore({
  report,
  canEdit,
  changing,
  onShare,
  onChangeStatus,
}: {
  report: ReportDetail
  canEdit: boolean
  changing: boolean
  onShare: () => void
  onChangeStatus: (status: ReportStatus) => void
}) {
  const ownWorkflow = useOwnReportWorkflow()

  const reopens =
    canEdit &&
    report.lockedAt === null &&
    !ownWorkflow &&
    report.status !== 'draft'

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
