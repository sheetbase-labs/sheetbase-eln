import type { Crumb } from '#/components/ui/breadcrumb'
import type { RecordFact } from '#/components/record-page/record-page'
import { ObjectLink } from '#/components/ui/object-link'
import type { ReportDetail } from '#/lib/reports'
import { t } from '#/copy'

export function reportFacts(report: ReportDetail): RecordFact[] {
  if (!report.projectTitle) return []

  return [
    {
      label: t('projects.reports.builder.project'),
      value: (
        <ObjectLink kind="project" id={report.projectId} mono={false}>
          {report.projectTitle}
        </ObjectLink>
      ),
    },
  ]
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
