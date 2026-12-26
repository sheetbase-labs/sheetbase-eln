import {
  RECORD_TITLE_CLASS,
  RECORD_TITLE_ONE_LINE_CLASS,
} from '#/components/record-page/record-title-class'
import { TitleField } from '#/components/reports/title-field'
import type { ReportEdits } from '#/components/reports/use-report-edits'
import { Person } from '#/components/ui/person'
import type { ReportDetail } from '#/lib/reports'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

export function ReportOwner({
  report,
  name,
}: {
  report: ReportDetail
  name: string
}) {
  return (
    <Person name={name} userId={report.createdByUserId} className="text-fg" />
  )
}

/** The report's title, typed over in the header as an experiment's is. */
export function ReportTitle({
  report,
  edits,
}: {
  report: ReportDetail
  edits: Pick<ReportEdits, 'retitle'> | null
}) {
  if (!edits) return report.title

  return (
    <TitleField
      label={t('projects.reports.builder.title')}
      value={report.title}
      required
      onSave={(title) => edits.retitle({ title })}
      className={cn(RECORD_TITLE_CLASS, RECORD_TITLE_ONE_LINE_CLASS)}
    />
  )
}
