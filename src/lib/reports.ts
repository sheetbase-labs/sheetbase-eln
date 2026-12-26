import { z } from 'zod'
import { workflowStatusEntry } from '#/lib/workflow-words'

import { DataClientError } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import type { NotebookBlock } from '#/lib/notebook-data'
import type { Tone } from '#/components/ui/status'
import { frozenSheetGridFromEvidence } from '#/lib/frozen-sheet-grid'
import type { FrozenSheetGrid } from '#/lib/frozen-sheet-grid'
import { sheetEvidenceFromEnvelope } from '#/lib/sheet-evidence'
import { t } from '#/copy'
import { toneOf } from '#/lib/status-tone'

export const REPORT_STATUSES = [
  'draft',
  'in_review',
  'approved',
  'published',
  'archived',
] as const

export type ReportStatus = (typeof REPORT_STATUSES)[number]

export type SectionValidation =
  'pending' | 'valid' | 'missing_source' | 'stale' | 'locked'

const storedJsonSchema = z.json()

type StoredJson = z.infer<typeof storedJsonSchema>

export interface ReportListRow {
  recordId: string
  definitionId: string
  identifier: string
  title: string
  subtitle: string | null
  status: string
  version: number
  projectId: string | null
  projectTitle: string | null
  sectionCount: number
  lastGeneratedAt: string | null
  createdByUserId: string
  updatedAt: string
}

export interface ReportSectionSourceRef {
  blockId?: string
  recordId?: string
  recordIdentifier?: string
  revisionVersion?: number

  comparison?: ComparedVersion[]
}

/** The submitted version of an experiment that a comparison quotes. */
export interface ComparedVersion {
  recordId: string
  revisionId: string
  recordIdentifier: string
  revisionVersion: number
}

interface FrozenBlockWire {
  id?: string
  type?: string
  payload?: NotebookBlock['payload']
  payload_schema_version?: number
  order?: number
  version?: number
}

export interface ReportSectionFrozenPayload {
  block?: FrozenBlockWire

  snapshot?: StoredJson

  revisionDigest?: string

  /** The submitted sheet's columns and rows, for a section that shows one. */
  sheet?: StoredJson

  /** The numbers recorded for an analysis when it was submitted. */
  analysisResult?: StoredJson

  /** One row for each experiment a comparison section holds. */
  comparison?: StoredJson
}

export interface ReportSectionValidationDetail {
  blockId?: string
  reason?: string
  lockedAt?: string
}

export interface ReportSection {
  id: string
  position: number
  title: string
  description: string | null
  sectionType: string
  sourceType: string
  sourceRevisionId: string | null
  sourceRef: ReportSectionSourceRef
  frozenPayload: ReportSectionFrozenPayload
  validationStatus: SectionValidation
  validationDetail: ReportSectionValidationDetail
}

export interface ReportDetail {
  definitionId: string
  recordId: string
  workspaceId: string
  projectId: string | null
  projectTitle: string | null
  identifier: string
  title: string
  subtitle: string | null
  status: string
  version: number
  createdByUserId: string
  createdAt: string
  updatedAt: string

  lockedAt: string | null
  sections: ReportSection[]
}

export interface ReportGeneration {
  id: string
  reportVersion: number
  outputFormat: string

  checksum: string
  sizeBytes: number
  actorUserId: string
  generatedAt: string
}

export const reportKeys = {
  all: ['ui-port', 'reports'] as const,
  list: ['ui-port', 'reports', 'list'] as const,
  detail: (recordId: string) =>
    ['ui-port', 'reports', 'detail', recordId] as const,
  generations: (definitionId: string) =>
    ['ui-port', 'reports', 'generations', definitionId] as const,
  evidence: (projectId: string | null) =>
    ['ui-port', 'reports', 'evidence', projectId] as const,
}

export interface ReportStatusBadge {
  tone: Tone
  label: string
}

export function reportStatus(status: string): ReportStatusBadge {
  const own = workflowStatusEntry(status, 'report')

  if (own) return { tone: own.tone, label: own.label }

  switch (status) {
    case 'approved':
    case 'published':
      return {
        tone: toneOf('published'),
        label: t('projects.reports.status.approved'),
      }
    case 'in_review':
      return {
        tone: toneOf('in_review'),
        label: t('projects.reports.status.inReview'),
      }
    case 'draft':
      return {
        tone: toneOf('draft'),
        label: t('projects.reports.status.draft'),
      }
    case 'archived':
      return {
        tone: toneOf('archived'),
        label: t('projects.reports.status.archived'),
      }
    default:
      return { tone: 'none', label: status }
  }
}

interface ListWire {
  id: string
  record_id: string
  project_id: string | null
  title: string
  subtitle: string | null
  document_identifier: string
  status: string
  version: number
  created_by_user_id: string
  updated_at: string
  projects: { title: string } | null
  report_sections: Array<{ count: number }>
  report_generations: Array<{ generated_at: string }>
}

export async function fetchReports(
  client: DataClient,
): Promise<ReportListRow[]> {
  const rows = await client.list<ListWire>(
    'report_definitions',
    '?select=id,record_id,project_id,title,subtitle,document_identifier,status,version,created_by_user_id,updated_at,projects(title),report_sections(count),report_generations(generated_at)&report_generations.order=generated_at.desc&report_generations.limit=1&order=updated_at.desc',
  )

  return rows.map((r) => ({
    recordId: r.record_id,
    definitionId: r.id,
    identifier: r.document_identifier,
    title: r.title,
    subtitle: r.subtitle,
    status: r.status,
    version: r.version,
    projectId: r.project_id,
    projectTitle: r.projects?.title ?? null,
    sectionCount: r.report_sections.at(0)?.count ?? 0,
    lastGeneratedAt: r.report_generations.at(0)?.generated_at ?? null,
    createdByUserId: r.created_by_user_id,
    updatedAt: r.updated_at,
  }))
}

interface DetailWire {
  id: string
  workspace_id: string
  record_id: string
  project_id: string | null
  title: string
  subtitle: string | null
  document_identifier: string
  status: string
  version: number
  created_by_user_id: string
  created_at: string
  updated_at: string
  projects: { title: string } | null
  report_sections: Array<{
    id: string
    position: number
    title: string
    description: string | null
    section_type: string
    source_type: string
    source_revision_id: string | null
    source_ref: ReportSectionSourceRef
    frozen_payload: ReportSectionFrozenPayload
    validation_status: SectionValidation
    validation_detail: ReportSectionValidationDetail
  }>
}

const sheetWire = z.array(
  z.object({
    revision_id: z.string(),
    block_id: z.string(),
    instance_id: z.string(),
    composed_grid: z.json(),
    instance_state: z.json(),
  }),
)

/** A report locked before sections kept their tables still names the version. */
async function withMissingSheets(
  client: DataClient,
  sections: ReportSection[],
): Promise<ReportSection[]> {
  const lacking = sections.filter(
    (section) =>
      section.frozenPayload.block?.type === 'sheet' &&
      !section.frozenPayload.sheet &&
      section.sourceRevisionId,
  )

  if (lacking.length === 0) return sections

  const ids = [...new Set(lacking.map((section) => section.sourceRevisionId))]

  const found = sheetWire.parse(
    await client.list(
      'revision_sheet_evidence',
      `?revision_id=in.(${ids.join(',')})&select=revision_id,block_id,instance_id,composed_grid,instance_state`,
    ),
  )

  return sections.map((section) => {
    const sheet = found.find(
      (row) =>
        row.revision_id === section.sourceRevisionId &&
        row.block_id === section.frozenPayload.block?.id,
    )

    if (!sheet || section.frozenPayload.sheet) return section

    return {
      ...section,
      frozenPayload: {
        ...section.frozenPayload,
        sheet: {
          blockId: sheet.block_id,
          instanceId: sheet.instance_id,
          composedGrid: sheet.composed_grid,
          instanceState: sheet.instance_state,
        },
      },
    }
  })
}

export async function fetchReport(
  client: DataClient,
  recordId: string,
): Promise<ReportDetail | null> {
  const id = z.uuid().parse(recordId)

  const rows = await client.list<DetailWire>(
    'report_definitions',
    `?record_id=eq.${id}&select=id,workspace_id,record_id,project_id,title,subtitle,document_identifier,status,version,created_by_user_id,created_at,updated_at,projects(title),report_sections(id,position,title,description,section_type,source_type,source_revision_id,source_ref,frozen_payload,validation_status,validation_detail)&report_sections.order=position.asc,id.asc&limit=1`,
  )

  const r = rows.at(0)

  if (!r) return null

  const locks = await client.list<{ locked_at: string | null }>(
    'records',
    `?id=eq.${id}&select=locked_at&limit=1`,
  )

  return {
    lockedAt: locks.at(0)?.locked_at ?? null,
    definitionId: r.id,
    recordId: r.record_id,
    workspaceId: r.workspace_id,
    projectId: r.project_id,
    projectTitle: r.projects?.title ?? null,
    identifier: r.document_identifier,
    title: r.title,
    subtitle: r.subtitle,
    status: r.status,
    version: r.version,
    createdByUserId: r.created_by_user_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    sections: await withMissingSheets(
      client,
      r.report_sections.map((s) => ({
        id: s.id,
        position: s.position,
        title: s.title,
        description: s.description,
        sectionType: s.section_type,
        sourceType: s.source_type,
        sourceRevisionId: s.source_revision_id,
        sourceRef: s.source_ref,
        frozenPayload: s.frozen_payload,
        validationStatus: s.validation_status,
        validationDetail: s.validation_detail,
      })),
    ),
  }
}

export async function createReport(
  client: DataClient,
  input: {
    workspaceId: string
    title: string
    subtitle?: string
    projectId?: string | null
  },
): Promise<{ recordId: string; definitionId: string }> {
  const row = await client.rpc<{ id: string; record_id: string }>(
    'create_report_definition',
    {
      p_workspace_id: input.workspaceId,
      p_title: input.title.trim(),
      p_subtitle: input.subtitle?.trim() || null,
      p_project_id: input.projectId || null,
    },
  )

  return { recordId: row.record_id, definitionId: row.id }
}

export async function updateReport(
  client: DataClient,
  input: {
    workspaceId: string
    definitionId: string
    title?: string
    subtitle?: string
    status?: string
  },
): Promise<void> {
  await client.rpc('update_report_definition', {
    p_workspace_id: input.workspaceId,
    p_report_id: input.definitionId,
    p_title: input.title ?? null,
    p_subtitle: input.subtitle ?? null,
    p_status: input.status ?? null,
  })
}

export interface SectionKind {
  sectionType: string
  sourceType: string
}

export function sectionKindForBlock(blockType: string): SectionKind {
  switch (blockType) {
    case 'chart':
    case 'analysis':
      return { sectionType: 'chart', sourceType: 'chart_block' }
    case 'table':
    case 'sheet':
      return { sectionType: 'table', sourceType: 'table_block' }
    case 'file':
      return { sectionType: 'file', sourceType: 'revision_block' }
    default:
      return { sectionType: 'text', sourceType: 'revision_block' }
  }
}

export async function addTextSection(
  client: DataClient,
  input: {
    workspaceId: string
    definitionId: string
    title: string
    body?: string
  },
): Promise<{ id: string }> {
  return client.rpc<{ id: string }>('add_report_section', {
    p_workspace_id: input.workspaceId,
    p_report_id: input.definitionId,
    p_title: input.title.trim(),
    p_description: input.body?.trim() || null,
    p_section_type: 'text',
    p_source_type: 'free_text',
  })
}

export interface EvidenceChoice {
  revisionId: string
  blockId: string
  blockType: string
  recordIdentifier: string
  recordId: string
  revisionVersion: number
}

export async function addEvidenceSection(
  client: DataClient,
  input: {
    workspaceId: string
    definitionId: string
    title: string
    evidence: EvidenceChoice
  },
): Promise<{ id: string }> {
  const kind = sectionKindForBlock(input.evidence.blockType)

  const section = await client.rpc<{ id: string }>('add_report_section', {
    p_workspace_id: input.workspaceId,
    p_report_id: input.definitionId,
    p_title: input.title.trim(),
    p_description: null,
    p_section_type: kind.sectionType,
    p_source_type: kind.sourceType,
  })

  await bindEvidence(client, {
    workspaceId: input.workspaceId,
    sectionId: section.id,
    evidence: input.evidence,
  })

  return section
}

/** Fills a section with one row for each experiment, from its submitted results. */
export async function compareRecords(
  client: DataClient,
  input: {
    workspaceId: string
    sectionId: string
    recordIds: string[]
    /** The exact versions to quote; the latest of each when left out. */
    revisionIds?: string[]
  },
): Promise<void> {
  await client.rpc('compare_report_records', {
    p_workspace_id: input.workspaceId,
    p_section_id: input.sectionId,
    p_record_ids: input.recordIds,
    p_revision_ids: input.revisionIds ?? null,
  })
}

export async function addComparisonSection(
  client: DataClient,
  input: {
    workspaceId: string
    definitionId: string
    title: string
    recordIds: string[]
    revisionIds?: string[]
  },
): Promise<{ id: string }> {
  const section = await client.rpc<{ id: string }>('add_report_section', {
    p_workspace_id: input.workspaceId,
    p_report_id: input.definitionId,
    p_title: input.title.trim(),
    p_description: null,
    p_section_type: 'table',
    p_source_type: 'comparison',
  })

  await compareRecords(client, { ...input, sectionId: section.id })

  return section
}

/** Starts a report that already holds the results of the chosen experiments. */
export async function draftReport(
  client: DataClient,
  input: {
    workspaceId: string
    title: string
    subtitle?: string
    projectId?: string | null
    recordIds: string[]
  },
): Promise<{ recordId: string; definitionId: string }> {
  const row = await client.rpc<{ id: string; record_id: string }>(
    'draft_report',
    {
      p_workspace_id: input.workspaceId,
      p_title: input.title.trim(),
      p_record_ids: input.recordIds,
      p_project_id: input.projectId || null,
      p_subtitle: input.subtitle?.trim() || null,
    },
  )

  return { recordId: row.record_id, definitionId: row.id }
}

/** Puts a removed section back as it was, at the end of the report. */
export async function restoreSection(
  client: DataClient,
  input: {
    workspaceId: string
    definitionId: string
    section: ReportSection
  },
): Promise<{ id: string }> {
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

  return addTextSection(client, {
    ...report,
    title: section.title,
    body: section.description ?? undefined,
  })
}

const savedSchema = z.object({
  generation_inputs: z.object({
    title: z.string(),
    subtitle: z.string().nullable().catch(null),
    sections: z.array(
      z.object({
        sectionId: z.string(),
        position: z.number(),
        title: z.string(),
        description: z.string().nullable().catch(null),
        sectionType: z.string(),
        sourceType: z.string(),
        sourceRevisionId: z.string().nullable().catch(null),
        sourceRef: z.custom<ReportSectionSourceRef>().catch({}),
        frozenPayload: z.custom<ReportSectionFrozenPayload>().catch({}),
      }),
    ),
  }),
})

export type ReportContent = Pick<
  ReportDetail,
  'title' | 'subtitle' | 'sections'
>

/** What a saved copy holds, to show it the way the report page does. */
export async function fetchSavedReport(
  client: DataClient,
  generationId: string,
): Promise<ReportContent | null> {
  const id = z.uuid().parse(generationId)

  const rows = await client.list<unknown>(
    'report_generations',
    `?id=eq.${id}&select=generation_inputs&limit=1`,
  )

  const parsed = savedSchema.safeParse(rows.at(0))

  if (!parsed.success) return null
  const { title, subtitle, sections } = parsed.data.generation_inputs

  return {
    title,
    subtitle,
    sections: await withMissingSheets(
      client,
      sections.map(({ sectionId, ...section }) => ({
        ...section,
        id: sectionId,
        sourceRef: section.sourceRef,
        frozenPayload: section.frozenPayload,
        validationStatus: 'valid',
        validationDetail: {},
      })),
    ),
  }
}

export async function bindEvidence(
  client: DataClient,
  input: { workspaceId: string; sectionId: string; evidence: EvidenceChoice },
): Promise<void> {
  await client.rpc('bind_report_section_source', {
    p_workspace_id: input.workspaceId,
    p_section_id: input.sectionId,
    p_source_revision_id: input.evidence.revisionId,
    p_source_ref: {
      blockId: input.evidence.blockId,
      recordId: input.evidence.recordId,
      recordIdentifier: input.evidence.recordIdentifier,
      revisionVersion: input.evidence.revisionVersion,
    },
  })
}

export async function updateSection(
  client: DataClient,
  input: {
    workspaceId: string
    sectionId: string
    title?: string

    body?: string
  },
): Promise<void> {
  await client.rpc('update_report_section', {
    p_workspace_id: input.workspaceId,
    p_section_id: input.sectionId,
    p_title: input.title ?? null,
    p_description: input.body ?? null,
  })
}

export async function removeSection(
  client: DataClient,
  input: { workspaceId: string; sectionId: string },
): Promise<void> {
  await client.rpc('remove_report_section', {
    p_workspace_id: input.workspaceId,
    p_section_id: input.sectionId,
  })
}

export async function reorderSections(
  client: DataClient,
  input: { workspaceId: string; definitionId: string; sectionIds: string[] },
): Promise<void> {
  await client.rpc('reorder_report_sections', {
    p_workspace_id: input.workspaceId,
    p_report_id: input.definitionId,
    p_section_ids: input.sectionIds,
  })
}

/** The order with one section moved to a place, or put in at it. */
export function placeId(
  ids: readonly string[],
  id: string,
  index: number,
): string[] {
  const rest = ids.filter((other) => other !== id)
  rest.splice(Math.min(Math.max(index, 0), rest.length), 0, id)

  return rest
}

interface GenerationWire {
  id: string
  report_version: number
  output_format: string
  output_checksum: string
  output_size_bytes: number | string
  actor_user_id: string
  generated_at: string
}

function mapGeneration(g: GenerationWire): ReportGeneration {
  return {
    id: g.id,
    reportVersion: g.report_version,
    outputFormat: g.output_format,
    checksum: g.output_checksum,
    sizeBytes: Number(g.output_size_bytes),
    actorUserId: g.actor_user_id,
    generatedAt: g.generated_at,
  }
}

export function isPermissionDenied(error: Error): boolean {
  return (
    error instanceof DataClientError &&
    (error.code === 'permission_denied' ||
      error.code === '42501' ||
      error.status === 403)
  )
}

export function reportAccess(
  access: { can_edit: boolean; can_review: boolean } | undefined,
) {
  if (access === undefined) return { canEdit: true, canGenerate: true }

  return {
    canEdit: access.can_edit,
    canGenerate: access.can_edit || access.can_review,
  }
}

export async function generateReport(
  client: DataClient,
  input: { workspaceId: string; definitionId: string },
): Promise<ReportGeneration> {
  const row = await client.rpc<GenerationWire>('generate_report', {
    p_workspace_id: input.workspaceId,
    p_report_id: input.definitionId,
    p_output_format: 'html',
  })

  return mapGeneration(row)
}

export async function fetchGenerations(
  client: DataClient,
  definitionId: string,
): Promise<ReportGeneration[]> {
  const id = z.uuid().parse(definitionId)

  const rows = await client.list<GenerationWire>(
    'report_generations',
    `?report_id=eq.${id}&select=id,report_version,output_format,output_checksum,output_size_bytes,actor_user_id,generated_at&order=generated_at.desc&limit=50`,
  )

  return rows.map(mapGeneration)
}

export function fingerprint(checksum: string): string {
  const head = checksum.slice(0, 8).toUpperCase()

  return `${head.slice(0, 4)}-${head.slice(4)}`
}

export function payloadText(payload: StoredJson): string {
  const out: string[] = []

  const walk = (node: StoredJson) => {
    if (Array.isArray(node)) {
      for (const item of node) walk(item)

      return
    }

    if (!z.util.isObject(node)) return

    for (const [key, value] of Object.entries(node)) {
      const text = z.string().safeParse(value)

      if (key === 'text' && text.success) out.push(text.data)
      else walk(value)
    }
  }

  walk(payload)

  return out.join(' ').replace(/\s+/g, ' ').trim()
}

export function frozenBlockOf(section: ReportSection): NotebookBlock | null {
  const block = section.frozenPayload.block

  if (!block?.id || !block.type) return null

  return {
    id: block.id,
    recordId: section.sourceRef.recordId ?? '',
    type: block.type,
    payload: block.payload ?? {},
    payloadSchemaVersion: block.payload_schema_version ?? 1,
    order: block.order ?? 0,
    version: block.version ?? 1,
  }
}

/** "Table 1", "Figure 2": numbered in the order they appear. */
export function captionOf(
  sections: readonly ReportSection[],
): Map<string, string> {
  const captions = new Map<string, string>()
  let tables = 0
  let figures = 0

  for (const section of sections) {
    const type = section.frozenPayload.block?.type

    if (
      type === 'sheet' ||
      type === 'table' ||
      section.frozenPayload.comparison
    )
      captions.set(
        section.id,
        t('projects.reports.section.table', { n: ++tables }),
      )
    else if (type === 'chart' || type === 'analysis')
      captions.set(
        section.id,
        t('projects.reports.section.figure', { n: ++figures }),
      )
  }

  return captions
}

/** The table a sheet section shows, as it was submitted. */
export function frozenSheetOf(section: ReportSection): FrozenSheetGrid | null {
  const evidence = sheetEvidenceFromEnvelope({
    sheetEvidence: [section.frozenPayload.sheet],
  })
    .values()
    .next().value

  if (!evidence) return null
  const grid = frozenSheetGridFromEvidence(evidence)

  return grid.columns.length > 0 ? grid : null
}
