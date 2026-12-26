import { useMemo, useRef } from 'react'

import { BlockChoicesProvider } from '#/components/notebook/block-choices'
import { NotebookDocument } from '#/components/notebook/notebook-document'
import type { NotebookDocumentProps } from '#/components/notebook/notebook-document'
import { DropdownMenuItem } from '#/components/ui/dropdown-menu'
import { defaultPayloadFor } from '#/lib/blocks/registry'
import { uploadBlockFile } from '#/lib/file-attach'
import {
  notebookDataClient,
  parseNotebookBlockPayload,
} from '#/lib/notebook-data'
import type { NotebookBlock, NotebookRecord } from '#/lib/notebook-data'
import {
  COMPARISON_BLOCK,
  PLUGIN_SECTION_BLOCK,
  RESULT_BLOCK,
  reportBlockChoices,
  reportBlocks,
} from '#/lib/report-blocks'
import type { EvidenceRecord } from '#/lib/report-evidence'
import { captionOf } from '#/lib/reports'
import type { ReportContent, ReportSection } from '#/lib/reports'
import { t } from '#/copy'

import { ReportResult } from './report-result'
import type { ReportEdits } from './use-report-edits'

/** What editing a report needs besides the report itself. */
export interface ReportEditing {
  edits: ReportEdits
  /** The latest submitted version of each experiment the report quotes. */
  latest: ReadonlyMap<string, EvidenceRecord>
  pickResult: (index: number) => void
  compare: (index: number, section: ReportSection | null) => void
  /** Null when no plugin writes report sections. */
  addPlugin: ((index: number) => void) | null
}

type DocumentProps = Pick<
  NotebookDocumentProps,
  | 'initialBlockHash'
  | 'onBlockHashChange'
  | 'collapsedSections'
  | 'onToggleSection'
  | 'collaborationWorkspaceId'
  | 'collaborationRole'
  | 'onUnsavedWorkChange'
  | 'offline'
>

/**
 * A report, written in the notebook's own document. Its blocks are kept as
 * report sections; results from experiments are blocks only a report has.
 */
export function ReportDocument({
  record,
  sections,
  editing,
  ...documentProps
}: {
  record: NotebookRecord
  sections: ReportContent['sections']
  editing: ReportEditing | null
} & DocumentProps) {
  const captions = captionOf(sections)
  const edits = editing?.edits
  const { projectId } = record

  const blocks = useMemo(
    () => reportBlocks(record.id, sections),
    [record.id, sections],
  )

  const hasPlugins = Boolean(editing?.addPlugin)

  const choices = useMemo(
    () => ({
      options: reportBlockChoices({
        plugins: hasPlugins,
        files: projectId !== null,
      }),
      plugins: false,
    }),
    [hasPlugins, projectId],
  )

  // A deleted result comes back as the section it was, not only its title.
  const removed = useRef(new WeakMap<object, ReportSection>())

  const sectionOf = (block: NotebookBlock) =>
    sections.find((section) => section.id === block.id)

  const placeAfter = (blockId: string | null | undefined) =>
    blockId
      ? sections.findIndex((section) => section.id === blockId) + 1
      : sections.length

  /** Opens what picks a result, or puts a block straight in. */
  async function insertAt(
    type: string,
    index: number,
    payload?: NotebookBlock['payload'],
  ): Promise<string | undefined> {
    if (!editing) return undefined

    if (type === RESULT_BLOCK) editing.pickResult(index)
    else if (type === COMPARISON_BLOCK) editing.compare(index, null)
    else if (type === PLUGIN_SECTION_BLOCK) editing.addPlugin?.(index)
    else
      return editing.edits.insert(
        {
          type,
          payload: parseNotebookBlockPayload(
            payload ?? defaultPayloadFor(type),
          ),
        },
        index,
      )

    return undefined
  }

  if (!editing && sections.length === 0)
    return (
      <p className="m-0 py-4 text-body text-fg-muted">
        {t('projects.reports.builder.nothingYet')}
      </p>
    )

  return (
    <BlockChoicesProvider value={choices}>
      <NotebookDocument
        {...documentProps}
        record={record}
        blocks={blocks}
        readOnly={!editing}
        // The page's own line says why it can't be changed.
        partLocked={!editing}
        emptyText={{
          title: t('projects.reports.builder.emptyTitle'),
          description: t('projects.reports.builder.emptyBody'),
        }}
        onSaveBlock={async (block, payload) =>
          edits ? edits.write(block.id, payload) : { ok: true }
        }
        onInsertBlock={(type, afterBlockId, options) =>
          insertAt(type, placeAfter(afterBlockId), options?.payload)
        }
        onReplaceBlock={async (block, type, options) => {
          const index = placeAfter(block.id) - 1

          await edits?.remove(block.id)

          return insertAt(type, index, options?.payload)
        }}
        onDuplicateBlock={async (block) => {
          const section = sectionOf(block)

          return section && edits?.restore(section, placeAfter(block.id))
        }}
        onDeleteBlock={async (block) => {
          const section = sectionOf(block)

          if (section) removed.current.set(block.payload, section)
          await edits?.remove(block.id)
        }}
        onUndoDelete={async (type, payload, { afterBlockId }) => {
          const index = afterBlockId ? placeAfter(afterBlockId) : 0
          const section = removed.current.get(payload)

          const id = section
            ? await edits?.restore(section, index)
            : await insertAt(type, index, payload)

          return id ? { id } : undefined
        }}
        onMoveBlock={async (block, { afterBlockId }) => {
          const rest = sections.filter((section) => section.id !== block.id)

          await edits?.move(
            block.id,
            rest.findIndex((section) => section.id === afterBlockId) + 1,
          )
        }}
        onAttachFile={
          projectId && edits
            ? async (block, file) => {
                const saved = await edits.write(
                  block.id,
                  parseNotebookBlockPayload(
                    await uploadBlockFile(notebookDataClient, {
                      projectId,
                      file,
                    }),
                  ),
                )

                if (!saved.ok) throw new Error(saved.message)
              }
            : undefined
        }
        onRenameBlock={(block, title) => edits?.rename(block.id, title)}
        blockMenu={(block) => {
          const section = sectionOf(block)

          return editing && section?.sourceType === 'comparison' ? (
            <DropdownMenuItem
              icon="flask"
              onClick={() => editing.compare(0, section)}
            >
              {t('projects.reports.compare.choose')}
            </DropdownMenuItem>
          ) : null
        }}
        renderBlock={(block) => {
          const section = block.type === RESULT_BLOCK ? sectionOf(block) : null

          return section ? (
            <ReportResult
              section={section}
              caption={captions.get(section.id)}
              editing={editing}
            />
          ) : null
        }}
      />
    </BlockChoicesProvider>
  )
}
