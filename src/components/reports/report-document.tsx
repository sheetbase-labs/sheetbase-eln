import { BlockPreview } from '#/components/notebook/block-preview'
import { EmptyState } from '#/components/ui/empty-state'
import { frozenBlockOf } from '#/lib/reports'
import type { ReportDetail } from '#/lib/reports'
import { t } from '#/copy'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'

export function ReportDocument({ report }: { report: ReportDetail }) {
  if (report.sections.length === 0) {
    return (
      <EmptyState
        icon="report"
        className="items-center py-14 text-center"
        title={t('projects.reports.builder.previewEmpty')}
        description={t('projects.reports.builder.previewEmptyBody')}
      />
    )
  }

  return (
    <Card
      render={<article />}
      padding="none"
      className="mx-auto flex w-full max-w-[860px] flex-col gap-6 px-8 py-8 max-md:px-4"
    >
      <div className="flex flex-col gap-1 border-b border-border pb-4">
        <span className="mono text-label text-fg-muted">
          {report.identifier}
        </span>
        <SectionHeading>{report.title}</SectionHeading>
        {report.subtitle ? (
          <p className="text-body text-fg-muted">{report.subtitle}</p>
        ) : null}
      </div>
      {report.sections.map((section) => {
        const frozen =
          section.sourceType === 'free_text' ? null : frozenBlockOf(section)

        return (
          <section key={section.id} className="flex flex-col gap-2">
            <SectionHeading as="h3" level="group">
              {section.title}
            </SectionHeading>
            {section.sourceType === 'free_text' ? (
              <p className="whitespace-pre-wrap text-body">
                {section.description}
              </p>
            ) : frozen ? (
              <BlockPreview block={frozen} frozen />
            ) : null}
          </section>
        )
      })}
    </Card>
  )
}
