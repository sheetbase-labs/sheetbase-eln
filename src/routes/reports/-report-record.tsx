import type { Crumb } from '#/components/ui/breadcrumb'
import type { RecordFact } from '#/components/record-page/record-page'
import { ObjectLink } from '#/components/ui/object-link'
import type { TabsProps } from '#/components/ui/tabs'
import type { ReportDetail } from '#/lib/reports'
import { t } from '#/copy'

import { REPORT_TABS } from './-report-tabs'
import type { ReportTab } from './-report-tabs'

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
