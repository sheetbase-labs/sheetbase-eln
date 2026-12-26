import { t } from '#/copy'
import { PAYLOAD_SCHEMA_VERSION } from '#/lib/blocks/schema-version'
import { isRichTextPayload } from '#/lib/blocks/rich-text-data'
import { markdownToRichText } from '#/lib/blocks/rich-text-markdown'
import { BLOCK_PICKER_OPTIONS } from '#/lib/blocks/registry'
import type { BlockPickerOption } from '#/lib/blocks/registry'
import type { NotebookBlock, NotebookRecord } from '#/lib/notebook-data'
import { parseNotebookBlockPayload } from '#/lib/notebook-data'
import type {
  ReportDetail,
  ReportSection,
  SectionContentBlock,
} from '#/lib/reports'

/** What a report adds to the notebook's own blocks. */
export const RESULT_BLOCK = 'report_result'
export const COMPARISON_BLOCK = 'report_comparison'
export const PLUGIN_SECTION_BLOCK = 'report_plugin'

/** The notebook's blocks a report takes; the database holds the same list. */
const WRITTEN_BLOCKS = new Set([
  'rich_text',
  'checklist',
  'callout',
  'file',
  'linked_record',
  'metric',
  'conclusion',
])

/** What a conclusion is called when it is added from an experiment. */
const CONCLUSION_LABEL = 'Conclusion'

const RESULT_CHOICES: readonly BlockPickerOption[] = [
  {
    type: RESULT_BLOCK,
    label: t('projects.reports.insert.result'),
    description: t('projects.reports.insert.resultHint'),
    icon: 'flask',
    group: 'structure',
    aliases: ['sheet', 'table', 'chart', 'figure', 'evidence', 'data'],
    common: true,
  },
  {
    type: COMPARISON_BLOCK,
    label: t('projects.reports.insert.comparison'),
    description: t('projects.reports.insert.comparisonHint'),
    icon: 'table',
    group: 'structure',
    aliases: ['compare', 'summary', 'table', 'experiments'],
    common: true,
  },
]

const PLUGIN_CHOICE: BlockPickerOption = {
  type: PLUGIN_SECTION_BLOCK,
  label: t('projects.reports.insert.plugin'),
  description: t('projects.reports.insert.pluginHint'),
  icon: 'puzzle',
  group: 'structure',
  aliases: ['plugin'],
}

/** What the add and / menus offer in a report. */
export function reportBlockChoices(has: {
  plugins: boolean
  files: boolean
}): readonly BlockPickerOption[] {
  return [
    ...RESULT_CHOICES,
    ...(has.plugins ? [PLUGIN_CHOICE] : []),
    ...BLOCK_PICKER_OPTIONS.filter(
      ({ type }) => WRITTEN_BLOCKS.has(type) && (has.files || type !== 'file'),
    ),
  ]
}

/** What a section holds as a notebook block; null for a quoted result. */
export function contentOf(
  section:
    | Pick<ReportSection, 'content' | 'sourceType' | 'title' | 'description'>
    | undefined,
): SectionContentBlock | null {
  if (!section || section.sourceType !== 'free_text') return null

  // Text the editor can't read, which only the API could have sent, falls back
  // to the section's own words rather than showing nothing.
  if (
    section.content &&
    (section.content.type !== 'rich_text' ||
      isRichTextPayload(section.content.payload))
  )
    return section.content

  // Written through the API or before reports held blocks: title, then text.
  const doc = markdownToRichText(section.description ?? '')

  return {
    type: 'rich_text',
    payload: parseNotebookBlockPayload({
      doc: {
        type: 'doc',
        content: [
          ...(section.title
            ? [
                {
                  type: 'heading',
                  attrs: { level: 2 },
                  content: [{ type: 'text', text: section.title }],
                },
              ]
            : []),
          ...doc.content,
        ],
      },
    }),
  }
}

/** A value and a conclusion are drawn with their own name on them. */
function shownTitle(section: ReportSection): string {
  const block = section.frozenPayload.block

  const own =
    block?.type === 'metric'
      ? block.payload?.label
      : block?.type === 'conclusion'
        ? CONCLUSION_LABEL
        : undefined

  return section.title === own ? '' : section.title
}

/** Each section as the block the notebook's document shows. */
export function reportBlocks(
  recordId: string,
  sections: readonly ReportSection[],
): NotebookBlock[] {
  return sections.map((section, order) => ({
    ...(contentOf(section) ?? {
      type: RESULT_BLOCK,
      payload: { title: shownTitle(section) },
    }),
    id: section.id,
    recordId,
    payloadSchemaVersion: PAYLOAD_SCHEMA_VERSION,
    order,
    version: section.version,
  }))
}

/** A report as the notebook's document sees it. */
export function reportRecord(report: ReportDetail): NotebookRecord {
  return {
    id: report.recordId,
    projectId: report.projectId,
    kind: 'report',
    identifier: report.identifier,
    title: report.title,
    status: report.status,
    tags: [],
    structureVersion: report.version,
    metadataVersion: 1,
    createdAt: report.createdAt,
    updatedAt: report.updatedAt,
    archivedAt: null,
    deletedAt: null,
    createdByUserId: report.createdByUserId,
    updatedByUserId: null,
    properties: {},
    lockedAt: report.lockedAt,
    lockedByRevisionId: null,
  }
}
