import { Sortable, SortableItem } from '#/components/reui/sortable'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'
import { captionOf } from '#/lib/reports'
import type { ReportContent } from '#/lib/reports'
import { t } from '#/copy'

import { ReportSectionView } from './report-section'
import type { ReportEditing } from './report-section'
import { EmptyReport, SectionInserter } from './section-inserter'
import { TitleField } from './title-field'

/** The report as it reads, edited where it stands. */
export function ReportEditor({
  report,
  editing,
}: {
  report: ReportContent
  editing: ReportEditing | null
}) {
  const ids = report.sections.map((section) => section.id)
  const captions = captionOf(report.sections)

  const sections = report.sections.map((section, index) => (
    <ReportSectionView
      key={section.id}
      section={section}
      index={index}
      total={ids.length}
      caption={captions.get(section.id)}
      editing={editing}
    />
  ))

  return (
    <Card
      render={<article aria-label={report.title} />}
      padding="none"
      className="mx-auto w-full max-w-[820px] px-14 py-12 max-xl:mb-14 max-md:px-4 max-md:py-6"
    >
      <ReportHeading report={report} editing={editing} />
      {ids.length === 0 ? (
        editing ? (
          <EmptyReport inserts={editing} />
        ) : (
          <p className="m-0 text-body text-fg-muted">
            {t('projects.reports.builder.nothingYet')}
          </p>
        )
      ) : editing ? (
        <>
          <Sortable
            value={ids}
            onValueChange={() => {}}
            getItemValue={(id: string) => id}
            strategy="vertical"
            onMove={({ activeIndex, overIndex }) => {
              const id = ids.at(activeIndex)

              if (id) editing.edits.move(id, overIndex)
            }}
          >
            {sections.map((section, index) => (
              <SortableItem
                key={ids[index]}
                value={ids[index]}
                render={<div className="max-md:mb-7" />}
                // The handle is what moves it; the section itself is text.
                role={undefined}
                tabIndex={undefined}
                aria-disabled={undefined}
                aria-pressed={undefined}
                aria-roledescription={undefined}
                aria-describedby={undefined}
              >
                <SectionInserter
                  index={index}
                  inserts={editing}
                  shown={editing.edits.insertAt === index}
                />
                {section}
              </SortableItem>
            ))}
          </Sortable>
          <div className="mt-6">
            <SectionInserter index={ids.length} inserts={editing} shown />
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-7 pt-4">{sections}</div>
      )}
    </Card>
  )
}

function ReportHeading({
  report,
  editing,
}: {
  report: ReportContent
  editing: ReportEditing | null
}) {
  return (
    <hgroup className="border-b border-border pb-5 max-md:mb-3">
      <SectionHeading className="text-title">
        {editing ? (
          <TitleField
            label={t('projects.reports.builder.title')}
            value={report.title}
            required
            onSave={(title) => editing.edits.retitle({ title })}
          />
        ) : (
          report.title
        )}
      </SectionHeading>
      {editing ? (
        <div className="mt-1 text-prose text-fg-muted">
          <TitleField
            label={t('projects.reports.new.subtitleField')}
            placeholder={t('projects.reports.builder.subtitle')}
            value={report.subtitle ?? ''}
            onSave={(subtitle) => editing.edits.retitle({ subtitle })}
          />
        </div>
      ) : report.subtitle ? (
        <p className="m-0 mt-1 text-prose text-fg-muted">{report.subtitle}</p>
      ) : null}
    </hgroup>
  )
}
