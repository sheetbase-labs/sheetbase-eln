import type { DataClient } from '#/lib/data-client'
import { sectionWords } from '#/lib/report-words'
import {
  addComparisonSection,
  addEvidenceSection,
  addSection,
  addTextSection,
  sectionOf,
  wireContent,
} from '#/lib/reports'
import type {
  NewSection,
  ReportSection,
  SectionContentBlock,
  SectionWire,
} from '#/lib/reports'

// Kept out of reports.ts, which every page loads for its query keys: reading a
// block's words needs the notebook's text format.

/** Puts a notebook block into the report, in its place. */
export async function addBlockSection(
  client: DataClient,
  input: Omit<NewSection, 'title'> & { content: SectionContentBlock },
): Promise<ReportSection> {
  const { title, body } = sectionWords(input.content)

  return addSection(client, {
    ...input,
    title,
    body,
    kind: {
      sectionType: input.content.type === 'file' ? 'file' : 'text',
      sourceType: 'free_text',
    },
  })
}

/** Saves what a block says, unless someone else changed it first. */
export async function saveBlockSection(
  client: DataClient,
  input: {
    workspaceId: string
    sectionId: string
    expectedVersion: number
    content: SectionContentBlock
  },
): Promise<ReportSection> {
  const { title, body } = sectionWords(input.content)

  return sectionOf(
    await client.rpc<SectionWire>('update_report_section', {
      p_workspace_id: input.workspaceId,
      p_section_id: input.sectionId,
      p_title: title,
      p_description: body,
      p_content: wireContent(input.content),
      p_expected_version: input.expectedVersion,
    }),
  )
}

/** Puts a section in as it was: one taken out, or a second copy of one. */
export async function restoreSection(
  client: DataClient,
  input: {
    workspaceId: string
    definitionId: string
    section: ReportSection
    position: number | null
  },
): Promise<ReportSection> {
  const { section, ...report } = input
  const { sourceRef } = section

  if (sourceRef.comparison)
    return addComparisonSection(client, {
      ...report,
      title: section.title,
      recordIds: sourceRef.comparison.map((version) => version.recordId),
      revisionIds: sourceRef.comparison.map((version) => version.revisionId),
    })

  if (section.sourceRevisionId && sourceRef.blockId)
    return addEvidenceSection(client, {
      ...report,
      title: section.title,
      evidence: {
        revisionId: section.sourceRevisionId,
        blockId: sourceRef.blockId,
        blockType: section.frozenPayload.block?.type ?? '',
        recordId: sourceRef.recordId ?? '',
        recordIdentifier: sourceRef.recordIdentifier ?? '',
        revisionVersion: sourceRef.revisionVersion ?? 1,
      },
    })

  if (section.content)
    return addBlockSection(client, { ...report, content: section.content })

  return addTextSection(client, {
    ...report,
    title: section.title,
    body: section.description ?? undefined,
  })
}
