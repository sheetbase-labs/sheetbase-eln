import type { Crumb } from '#/components/ui/breadcrumb'
import type { ReportDetail } from '#/lib/reports'
import { t } from '#/copy'

export function reportTrail(report: ReportDetail): Crumb[] {
  return [
    ...(report.projectId && report.projectTitle
      ? [
          {
            label: report.projectTitle,
            link: {
              to: '/projects/$projectId' as const,
              params: { projectId: report.projectId },
            },
          },
        ]
      : []),
    {
      label: t('projects.reports.builder.back'),
      link: { to: '/reports' },
    },
    { label: report.identifier, mono: true },
  ]
}
