import { EvidencePanel } from '#/components/reports/evidence-panel'
import { SavedCopies } from '#/components/reports/saved-copies'
import type { ReportEdits } from '#/components/reports/use-report-edits'
import {
  RecordProperties,
  RecordSide,
} from '#/components/record-page/record-side-panel'
import { Tabs } from '#/components/ui/tabs'
import { formatDate } from '#/lib/format-date'
import type { ReportDetail, ReportGeneration } from '#/lib/reports'
import { t } from '#/copy'

export type ReportSideTab = 'results' | 'details'

/** Results to add while writing; what is known about the report otherwise. */
export function ReportSide({
  report,
  copies,
  edits,
  tab,
  onTabChange,
  userLabel,
}: {
  report: ReportDetail
  copies: readonly ReportGeneration[]
  edits: ReportEdits | null
  tab: ReportSideTab
  onTabChange: (tab: ReportSideTab) => void
  userLabel: (id: string) => string
}) {
  const details = (
    <ReportDetails report={report} copies={copies} userLabel={userLabel} />
  )

  if (!edits) return details

  return (
    <div className="flex flex-col gap-4">
      <Tabs
        mode="state"
        variant="segment"
        label={t('projects.reports.results.panel')}
        value={tab}
        onValueChange={(next) =>
          onTabChange(next === 'details' ? 'details' : 'results')
        }
        items={[
          { key: 'results', label: t('projects.reports.results.tab') },
          { key: 'details', label: t('projects.reports.results.detailsTab') },
        ]}
      />
      {tab === 'results' ? (
        <EvidencePanel
          projectId={report.projectId}
          sections={report.sections}
          edits={edits}
        />
      ) : (
        details
      )}
    </div>
  )
}

function ReportDetails({
  report,
  copies,
  userLabel,
}: {
  report: ReportDetail
  copies: readonly ReportGeneration[]
  userLabel: (id: string) => string
}) {
  return (
    <RecordSide
      properties={
        <RecordProperties
          items={[
            {
              label: t('projects.reports.builder.owner'),
              value: userLabel(report.createdByUserId),
            },
            {
              label: t('projects.reports.builder.created'),
              value: formatDate(report.createdAt),
            },
            {
              label: t('projects.reports.builder.updated'),
              value: formatDate(report.updatedAt),
            },
            {
              label: t('projects.reports.builder.version'),
              value: String(report.version),
            },
          ]}
        />
      }
      extra={<SavedCopies copies={copies} />}
      links={{ id: report.recordId }}
      activity={{ recordId: report.recordId }}
    />
  )
}
