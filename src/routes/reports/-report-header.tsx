/**
 * The report page's header: what it is, the two things a person can do with it
 * from here, its status line and its tabs. Split from the route so the page
 * keeps the body and the inspector.
 */
import { Link } from '@tanstack/react-router'
import { WorkflowStatusControl } from '#/components/record-page/workflow-status-control'
import { useRecordWorkflow } from '#/lib/use-record-workflow'

import { ObjectLink } from '#/components/ui/object-link'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/empty-state'
import { PageHeader } from '#/components/ui/layout'
import { Status } from '#/components/ui/status'
import { Tabs } from '#/components/ui/tabs'
import { PaneHeaderSlot } from '#/components/record-page/pane-header-slot'
import { FavouriteToggle } from '#/components/favourites/favourite-toggle'
import { FollowToggle } from '#/components/follow/follow-toggle'
import { reportStatus } from '#/lib/reports'
import type { ReportDetail, ReportStatus } from '#/lib/reports'
import { t } from '#/copy'

import { REPORT_TABS } from './-report-tabs'
import type { ReportTab } from './-report-tabs'

/** The next steps a report offers, as the status they lead to. */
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

export function ReportHeader({
  report,
  tab,
  ready,
  generating,
  canGenerate,
  changing,
  onShare,
  onGenerate,
  onChangeStatus,
}: {
  report: ReportDetail
  tab: ReportTab
  ready: boolean
  generating: boolean
  canGenerate: boolean
  changing: boolean
  onShare: () => void
  onGenerate: () => void
  onChangeStatus: (status: ReportStatus) => void
}) {
  const status = reportStatus(report.status)
  const workflow = useRecordWorkflow('report')

  // A lab's own workflow moves from its status menu, which keeps its rules.
  const ownWorkflow = workflow.data
    ? workflow.data.source !== 'built_in'
    : false

  return (
    <PageHeader
      trail={[
        {
          label: t('projects.reports.builder.back'),
          link: { to: '/reports' },
        },
        { label: report.identifier, mono: true },
      ]}
      title={report.title}
      actions={
        <>
          <FavouriteToggle kind="record" objectId={report.recordId} />
          <PaneHeaderSlot
            fallback={<FollowToggle kind="record" objectId={report.recordId} />}
          >
            <FollowToggle
              kind="record"
              objectId={report.recordId}
              appearance="pane"
            />
          </PaneHeaderSlot>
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
              generating ||
              report.sections.length === 0 ||
              !ready ||
              !canGenerate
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
      }
      meta={
        <>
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
          {report.subtitle ? <span>{report.subtitle}</span> : null}
          {report.projectTitle ? (
            <ObjectLink kind="project" id={report.projectId} mono={false}>
              {report.projectTitle}
            </ObjectLink>
          ) : null}
        </>
      }
      tabs={
        <Tabs
          mode="url"
          label={t('projects.reports.builder.tabsLabel')}
          value={tab}
          items={REPORT_TABS.map((key) => ({
            key,
            label: t(`projects.reports.builder.tabs.${key}`),
            count: key === 'build' ? report.sections.length : undefined,
            link: {
              search: { section: key === 'build' ? undefined : key },
            },
          }))}
        />
      }
    />
  )
}

/** The report when there is none yet: still loading, unreadable, or absent. */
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
