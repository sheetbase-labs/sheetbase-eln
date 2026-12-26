import { Icon } from '#/components/icons'
import { RecordDescription } from '#/components/record-description'
import { SortableItemHandle } from '#/components/reui/sortable'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { IconButton } from '#/components/ui/icon-button'
import { ObjectLink } from '#/components/ui/object-link'
import { SectionHeading } from '#/components/ui/section-heading'
import { RichTextContent } from '#/lib/blocks/rich-text'
import { markdownToRichText } from '#/lib/blocks/rich-text-markdown'
import type { EvidenceRecord } from '#/lib/report-evidence'
import { evidenceUpdate } from '#/lib/report-evidence'
import type { ReportSection } from '#/lib/reports'
import { t } from '#/copy'

import { SectionContent } from './section-content'
import type { SectionInserts } from './section-inserter'
import { TitleField } from './title-field'
import type { ReportEdits } from './use-report-edits'

/** What editing a report needs besides the report itself. */
export interface ReportEditing extends SectionInserts {
  edits: ReportEdits
  /** The latest submitted version of each experiment the report quotes. */
  latest: ReadonlyMap<string, EvidenceRecord>
}

export function ReportSectionView({
  section,
  index,
  total,
  caption,
  editing,
}: {
  section: ReportSection
  index: number
  total: number
  caption: string | undefined
  editing: ReportEditing | null
}) {
  return (
    <section
      aria-label={t('projects.reports.section.label', {
        title: section.title,
        n: index + 1,
      })}
      className="group/section relative flex flex-col gap-2"
    >
      {editing ? (
        <SectionControls
          section={section}
          index={index}
          total={total}
          editing={editing}
        />
      ) : null}
      <SectionHeading
        as="h3"
        className="flex items-baseline gap-2 max-md:pr-10"
      >
        <span className="num text-fg-muted">{index + 1}.</span>
        {editing ? (
          <TitleField
            label={t('projects.reports.section.titleField')}
            value={section.title}
            required
            autoFocus={editing.edits.newSectionId === section.id}
            onSave={(title) => editing.edits.rename(section.id, title)}
          />
        ) : (
          section.title
        )}
      </SectionHeading>
      {section.sourceType === 'free_text' ? (
        <SectionText section={section} edits={editing?.edits ?? null} />
      ) : (
        <>
          <SectionContent section={section} />
          <SourceLine section={section} caption={caption} editing={editing} />
        </>
      )}
    </section>
  )
}

function SectionText({
  section,
  edits,
}: {
  section: ReportSection
  edits: ReportEdits | null
}) {
  if (!edits)
    return (
      <div className="text-prose">
        <RichTextContent
          payload={{ doc: markdownToRichText(section.description ?? '') }}
        />
      </div>
    )

  return (
    <RecordDescription
      value={section.description}
      editable
      placeholder={t('projects.reports.section.textPlaceholder')}
      savedMessage={t('projects.reports.section.textSaved')}
      save={(next) => edits.write(section.id, next)}
    />
  )
}

function SectionControls({
  section,
  index,
  total,
  editing,
}: {
  section: ReportSection
  index: number
  total: number
  editing: ReportEditing
}) {
  const { edits } = editing

  return (
    <>
      <SortableItemHandle
        render={<button type="button" />}
        aria-label={t('projects.reports.section.drag', {
          title: section.title,
        })}
        className="absolute -left-8 top-1 rounded p-0.5 text-fg-muted opacity-0 transition-opacity duration-150 hover:bg-surface-hover focus-visible:opacity-100 group-hover/section:opacity-100 max-md:hidden"
      >
        <Icon name="move" size={14} />
      </SortableItemHandle>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <IconButton
              variant="quiet"
              icon="more"
              label={t('projects.reports.section.actions', {
                title: section.title,
              })}
              className="absolute -right-9 top-0 opacity-0 transition-opacity duration-150 focus-visible:opacity-100 group-hover/section:opacity-100 data-popup-open:opacity-100 max-md:-top-2 max-md:right-0 max-md:opacity-100"
            />
          }
        />
        <DropdownMenuContent align="end">
          {section.sourceType === 'comparison' ? (
            <DropdownMenuItem
              icon="flask"
              onClick={() => editing.compare(index, section)}
            >
              {t('projects.reports.compare.choose')}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            icon="arrowUp"
            disabled={index === 0}
            onClick={() => edits.move(section.id, index - 1)}
          >
            {t('projects.reports.section.moveUp')}
          </DropdownMenuItem>
          <DropdownMenuItem
            icon="arrowDown"
            disabled={index === total - 1}
            onClick={() => edits.move(section.id, index + 1)}
          >
            {t('projects.reports.section.moveDown')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem icon="trash" onClick={() => edits.remove(section)}>
            {t('projects.reports.section.remove')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

const RECORD_MARK = '\u0001'

/** Which submitted version a result came from, and a newer one when there is. */
export function SourceLine({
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
