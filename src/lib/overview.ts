import { z } from 'zod'

import type {
  NotebookBlock,
  NotebookRecord,
  RevisionWire,
} from './notebook-data'

export const SECTION_ORDER = [
  'notes',
  'materials',
  'procedures',
  'tables',
  'visualizations',
  'metrics',
  'files',
  'links',
  'tasks',
  'other',
] as const

export type SectionId = (typeof SECTION_ORDER)[number]

export const SECTION_LABELS: Record<SectionId, string> = {
  notes: 'Notes',
  materials: 'Materials',
  procedures: 'Procedures',
  tables: 'Tables & data',
  visualizations: 'Visualizations',
  metrics: 'Metrics',
  files: 'Files',
  links: 'Linked records',
  tasks: 'Tasks',
  other: 'Other',
}

export const BLOCK_SECTION_MAP: ReadonlyMap<string, SectionId> = new Map<
  string,
  SectionId
>([
  ['rich_text', 'notes'],
  ['callout', 'notes'],
  ['materials', 'materials'],
  ['protocol_reference', 'procedures'],
  ['procedure_step', 'procedures'],
  ['sheet', 'tables'],
  ['chart', 'visualizations'],
  ['plate_map', 'visualizations'],
  ['plate_run', 'visualizations'],
  ['structure', 'visualizations'],
  ['reaction', 'visualizations'],
  ['code_cell', 'visualizations'],
  ['sequence', 'visualizations'],
  ['metric', 'metrics'],
  ['file', 'files'],
  ['linked_record', 'links'],
  ['checklist', 'tasks'],
])

export function sectionForBlockType(type: string): SectionId {
  return BLOCK_SECTION_MAP.get(type) ?? 'other'
}

export interface SectionedBlock {
  block: NotebookBlock
  section: SectionId
}

export function assignSections(blocks: NotebookBlock[]): SectionedBlock[] {
  return blocks.map((block) => ({
    block,
    section: sectionForBlockType(block.type),
  }))
}

export interface OverviewSection {
  id: SectionId
  label: string
  blocks: NotebookBlock[]
}

export function composeSections(
  blocks: NotebookBlock[],
  excludedBlockIds: readonly string[] = [],
  includeEmpty = false,
): OverviewSection[] {
  const excluded = new Set(excludedBlockIds)
  const visible = blocks.filter((b) => !excluded.has(b.id))
  const sectioned = assignSections(visible)

  const sections: OverviewSection[] = []

  for (const sectionId of SECTION_ORDER) {
    const sectionBlocks = sectioned
      .filter((s) => s.section === sectionId)
      .map((s) => s.block)

    if (sectionBlocks.length > 0 || includeEmpty) {
      sections.push({
        id: sectionId,
        label: SECTION_LABELS[sectionId],
        blocks: sectionBlocks,
      })
    }
  }

  return sections
}

export interface OverviewConfig {
  excludedBlockIds: string[]
}

type StoredJson =
  | string
  | number
  | boolean
  | null
  | StoredJson[]
  | { [key: string]: StoredJson }

const storedOverviewSchema = z.object({
  overview: z
    .object({ excludedBlockIds: z.array(z.string()) })
    .optional()
    .catch(undefined),
})

export function getOverviewConfig(
  properties: NotebookRecord['properties'],
): OverviewConfig {
  const stored = storedOverviewSchema.safeParse(properties)

  return {
    excludedBlockIds: stored.success
      ? (stored.data.overview?.excludedBlockIds ?? [])
      : [],
  }
}

export function normaliseOverviewConfig(
  excludedBlockIds: StoredJson | undefined,
  knownBlockIds: readonly string[],
): OverviewConfig {
  if (!Array.isArray(excludedBlockIds)) {
    return { excludedBlockIds: [] }
  }

  const known = new Set(knownBlockIds)
  const valid: string[] = []

  for (const id of excludedBlockIds) {
    const blockId = z.string().safeParse(id)

    if (blockId.success && known.has(blockId.data)) valid.push(blockId.data)
  }

  return { excludedBlockIds: Array.from(new Set(valid)) }
}

export function mergeOverviewConfig(
  properties: NotebookRecord['properties'],
  config: OverviewConfig,
): NotebookRecord['properties'] {
  return {
    ...properties,
    overview: { excludedBlockIds: config.excludedBlockIds },
  }
}

export function toggleBlockExclusion(
  config: OverviewConfig,
  blockId: string,
  exclude: boolean,
): OverviewConfig {
  const set = new Set(config.excludedBlockIds)

  if (exclude) {
    set.add(blockId)
  } else {
    set.delete(blockId)
  }

  return { excludedBlockIds: Array.from(set) }
}

export function isBlockExcluded(
  config: OverviewConfig,
  blockId: string,
): boolean {
  return config.excludedBlockIds.includes(blockId)
}

export type OverviewMode = 'active' | 'locked' | 'archived' | 'historical'

export function detectOverviewMode(
  record: Pick<NotebookRecord, 'status' | 'archivedAt' | 'lockedAt'>,
  viewingRevision: boolean,
): OverviewMode {
  if (viewingRevision) return 'historical'

  if (record.archivedAt !== null) return 'archived'

  if (record.lockedAt !== null || record.status === 'locked') return 'locked'

  return 'active'
}

export function canConfigureOverview(mode: OverviewMode): boolean {
  return mode === 'active'
}

export const MODE_LABELS: Record<OverviewMode, string> = {
  active: 'Overview',
  locked: 'Locked',
  archived: 'Archived',
  historical: 'Historical',
}

export interface OverviewRevision {
  id: string
  recordId: string
  reason: string
  createdAt: string
  createdByUserId: string
  superseded: boolean
  blocks: NotebookBlock[]
  metadata: RevisionWire['metadata_snapshot']
}

export function toOverviewRevision(row: RevisionWire): OverviewRevision {
  return {
    id: row.id,
    recordId: row.record_id,
    reason: row.reason,
    createdAt: row.created_at,
    createdByUserId: row.created_by_user_id,
    superseded: row.superseded_by_revision_id !== null,
    blocks: row.block_snapshot.map((b) => ({
      id: b.id,
      recordId: row.record_id,
      type: b.type,
      payload: b.payload,
      payloadSchemaVersion: b.payload_schema_version,
      order: b.order,
      version: b.version,
    })),
    metadata: row.metadata_snapshot,
  }
}
