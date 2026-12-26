import { Button } from '#/components/ui/button'
import { ObjectLink } from '#/components/ui/object-link'
import { RichTextContent } from '#/lib/blocks/rich-text'
import { markdownToRichText } from '#/lib/blocks/rich-text-markdown'
import { evidenceUpdate } from '#/lib/report-evidence'
import type { ReportSection } from '#/lib/reports'
import { t } from '#/copy'

import type { ReportEditing } from './report-document'
import { SectionContent } from './section-content'

/** A result quoted from a submitted experiment, and which version it is. */
export function ReportResult({
  section,
  caption,
  editing,
}: {
  section: ReportSection
  caption: string | undefined
  editing: ReportEditing | null
}) {
  return (
    <div className="flex flex-col gap-2">
      {section.description ? (
        <div className="text-prose">
          <RichTextContent
            payload={{ doc: markdownToRichText(section.description) }}
          />
        </div>
      ) : null}
      <SectionContent section={section} />
      <SourceLine section={section} caption={caption} editing={editing} />
    </div>
  )
}

const RECORD_MARK = '\u0001'

/** Which submitted version a result came from, and a newer one when there is. */
function SourceLine({
  section,
  caption,
  editing,
}: {
  section: ReportSection
  caption?: string
  editing: ReportEditing | null
}) {
  const { recordIdentifier, recordId, revisionVersion } = section.sourceRef
  const update = editing ? evidenceUpdate(section, editing.latest) : null

  if (!recordIdentifier && !caption) return null

  const [before, after] = t('projects.reports.section.from', {
    record: RECORD_MARK,
    version: revisionVersion ?? 1,
  }).split(RECORD_MARK)

  return (
    <p className="m-0 flex flex-wrap items-baseline gap-x-1.5 text-label text-fg-muted">
      {caption ? (
        <strong className="font-medium text-fg">{caption}</strong>
      ) : null}
      {recordIdentifier ? (
        <span>
          {before}
          <ObjectLink
            kind="experiment"
            id={recordId}
            identifier={recordIdentifier}
          />
          {after}
        </span>
      ) : null}
      {update && editing ? (
        <Button
          variant="quiet"
          size="sm"
          onClick={() =>
            update.kind === 'comparison'
              ? editing.edits.compare(section, update.recordIds, null)
              : editing.edits.update(section, update.evidence)
          }
        >
          {update.kind === 'comparison'
            ? t('projects.reports.section.updateCompared')
            : t('projects.reports.section.update', {
                version: update.evidence.revisionVersion,
              })}
        </Button>
      ) : null}
    </p>
  )
}
