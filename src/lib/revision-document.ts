import { t } from '#/copy'
import { z } from 'zod'
import { diffRevisionEnvelopes } from './revision-diff'
import type {
  CanonicalRevisionEntity,
  CanonicalRevisionEnvelope,
  RevisionChange,
  RevisionChangeKind,
  RevisionDiffResult,
} from './revision-diff'
import type { CommentWire } from './comments-data'
import type { FrozenSheetEvidence } from './sheet-evidence'

export type DocumentAreaKey = 'metadata' | 'links' | 'formulas' | 'files'

export interface DocumentAreaSection {
  key: DocumentAreaKey
  label: string
  changes: RevisionChange[]
}

export type DocumentBlockPresence = 'added' | 'removed' | 'retained'

export interface DocumentBlockEntry {
  id: string
  type: string
  label: string
  order: number
  presence: DocumentBlockPresence

  block: CanonicalRevisionEntity

  before?: CanonicalRevisionEntity

  evidence?: FrozenSheetEvidence

  inline: RevisionChange[]

  changes: RevisionChange[]
}

export interface DocumentTableEntry {
  tableId: string
  label: string
  changes: RevisionChange[]
}

export interface RevisionDocument {
  revision: CanonicalRevisionEnvelope

  comparison: CanonicalRevisionEnvelope | null
  diff: RevisionDiffResult
  blocks: DocumentBlockEntry[]
  tables: DocumentTableEntry[]
  areas: DocumentAreaSection[]

  unattributed: RevisionChange[]
  counts: Record<RevisionChangeKind, number>
  changedBlockCount: number
  unchanged: boolean
}

const AREA_SECTION_LABELS: Record<DocumentAreaKey, string> = {
  metadata: t('projects.revisionDocument.recordMetadata'),
  links: t('projects.revisionDocument.linkedRecords'),
  formulas: t('projects.revisionDocument.formulas'),
  files: t('projects.revisionDocument.files'),
}

const AREA_SECTION_ORDER: DocumentAreaKey[] = [
  'metadata',
  'links',
  'formulas',
  'files',
]

const BLOCK_TYPE_LABELS = new Map<string, string>([
  ['rich_text', t('projects.revisionDocument.text')],
  ['heading', t('projects.revisionDocument.heading')],
  ['note', t('projects.revisionDocument.note')],
  ['callout', t('projects.revisionDocument.callout')],
  ['checklist', t('projects.revisionDocument.checklist')],
  ['metric', t('projects.revisionDocument.metric')],
  ['table', t('projects.revisionDocument.table')],
  ['sheet', t('projects.revisionDocument.sheet')],
  ['chart', t('projects.revisionDocument.chart')],
  ['analysis', t('projects.revisionDocument.analysis')],
  ['pipeline_output', t('projects.revisionDocument.pipelineOutput')],
  ['plate_map', t('projects.revisionDocument.plateMap')],
  ['plate_run', t('features.plateRuns.block.label')],
  ['structure', t('projects.revisionDocument.structure')],
  ['reaction', t('projects.revisionDocument.reaction')],
  ['code_cell', t('projects.revisionDocument.codeCell')],
  ['sequence', t('projects.revisionDocument.sequence')],
  ['file', t('projects.revisionDocument.file')],
  ['linked_record', t('projects.revisionDocument.linkedRecord')],
  ['protocol_reference', t('projects.revisionDocument.protocolReference')],
  ['materials', t('projects.revisionDocument.materials')],
  ['procedure_step', t('projects.revisionDocument.procedureStep')],
])

const canonicalEntity = z
  .record(z.string(), z.unknown())
  .refine((value) => !Array.isArray(value))

const nonEmptyText = z
  .string()
  .transform((value) => value.trim())
  .refine((value) => value.length > 0)

function isEntity(value: unknown): value is CanonicalRevisionEntity {
  return canonicalEntity.safeParse(value).success
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Frozen entity fields are raw JSON; this is the decoder that yields readable text or nothing.
function asString(value: unknown): string | null {
  const parsed = nonEmptyText.safeParse(value)

  return parsed.success ? parsed.data : null
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Frozen entity fields are raw JSON; this is the decoder that yields a number or nothing.
function numericField(value: unknown): number | undefined {
  const parsed = z.number().safeParse(value)

  return parsed.success ? parsed.data : undefined
}

export function blockLabel(block: CanonicalRevisionEntity): string {
  const payload = isEntity(block.payload) ? block.payload : null

  const own =
    asString(payload?.title) ??
    asString(payload?.text) ??
    asString(payload?.label) ??
    asString(payload?.displayName) ??
    asString(payload?.protocolTitle)

  if (own) return own.length > 80 ? `${own.slice(0, 79)}…` : own
  const type = asString(block.type) ?? 'block'

  return (
    BLOCK_TYPE_LABELS.get(type) ??
    t('projects.revisionDocument.blockId', { id: String(block.id) })
  )
}

function blockId(block: CanonicalRevisionEntity): string | null {
  return asString(block.id)
}

const scalarChangeValue = z.union([z.string(), z.number(), z.boolean()])

function isScalarChange(change: RevisionChange): boolean {
  if (change.kind === 'moved') return false

  if (
    change.before !== undefined &&
    !scalarChangeValue.safeParse(change.before).success
  )
    return false

  if (
    change.after !== undefined &&
    !scalarChangeValue.safeParse(change.after).success
  )
    return false

  return true
}

function isInlineTextChange(change: RevisionChange): boolean {
  if (!isScalarChange(change)) return false

  if (change.area === 'text') return true

  if (change.area === 'checklists' && change.path.at(-1) === 'text') return true

  return false
}

function changeBlockId(change: RevisionChange): string | null {
  if (change.area === 'tables') return change.tableId ?? null

  if (change.area === 'formulas') {
    const separator = change.identity.indexOf(':')

    return separator > 0 ? change.identity.slice(0, separator) : null
  }

  if (change.area === 'files') return null
  const separator = change.identity.indexOf(':')

  return separator > 0 ? change.identity.slice(0, separator) : change.identity
}

function sheetEvidenceByBlock(
  revision: CanonicalRevisionEnvelope,
): Map<string, FrozenSheetEvidence> {
  const map = new Map<string, FrozenSheetEvidence>()

  for (const evidence of revision.sheetEvidence ?? []) {
    map.set(evidence.blockId, evidence)
  }

  return map
}

export function buildRevisionDocument(
  before: CanonicalRevisionEnvelope | null,
  after: CanonicalRevisionEnvelope,
): RevisionDocument {
  const comparison = before
  const diff = diffRevisionEnvelopes(before ?? after, after)
  const evidenceByBlock = sheetEvidenceByBlock(after)
  const beforeBlocks = new Map<string, CanonicalRevisionEntity>()

  for (const block of before?.blocks ?? []) {
    const id = blockId(block)

    if (id) beforeBlocks.set(id, block)
  }

  const blocks: DocumentBlockEntry[] = []
  const attributed = new Set<string>()
  const blockIds = new Set<string>()

  for (const block of after.blocks) {
    const id = blockId(block)

    if (id) blockIds.add(id)
  }

  for (const block of before?.blocks ?? []) {
    const id = blockId(block)

    if (id && !blockIds.has(id)) blockIds.add(id)
  }

  const ordered = [...blockIds].sort((left, right) => {
    const leftBlock =
      after.blocks.find((block) => blockId(block) === left) ??
      beforeBlocks.get(left)

    const rightBlock =
      after.blocks.find((block) => blockId(block) === right) ??
      beforeBlocks.get(right)

    if (!leftBlock || !rightBlock) return left.localeCompare(right)
    const leftOrder = numericField(leftBlock.order) ?? 0

    const rightOrder = numericField(rightBlock.order) ?? 0

    return leftOrder - rightOrder || left.localeCompare(right)
  })

  for (const id of ordered) {
    const successor = after.blocks.find((block) => blockId(block) === id)
    const predecessor = beforeBlocks.get(id)
    const block = successor ?? predecessor

    if (!block) continue

    const changes = diff.changes.filter(
      (change) => changeBlockId(change) === id,
    )

    for (const change of changes) attributed.add(change.id)
    const inline = changes.filter(isInlineTextChange)

    const presence: DocumentBlockPresence = !predecessor
      ? 'added'
      : !successor
        ? 'removed'
        : 'retained'

    const entry: DocumentBlockEntry = {
      id,
      type: asString(block.type) ?? 'unknown',
      label: blockLabel(block),
      order: numericField(block.order) ?? blocks.length,
      presence,
      block,
      inline,
      changes,
    }

    if (predecessor && predecessor !== block) entry.before = predecessor

    const evidence = evidenceByBlock.get(id)

    if (evidence) entry.evidence = evidence

    blocks.push(entry)
  }

  const tables: DocumentTableEntry[] = []

  for (const summary of diff.tableSummaries) {
    tables.push({
      tableId: summary.tableId,
      label: summary.label,
      changes: summary.changes,
    })
  }

  const areas: DocumentAreaSection[] = []

  for (const key of AREA_SECTION_ORDER) {
    const changes = diff.changes.filter(
      (change) => change.area === key && !attributed.has(change.id),
    )

    if (changes.length > 0) {
      areas.push({ key, label: AREA_SECTION_LABELS[key], changes })
    }
  }

  const placed = new Set(attributed)

  for (const table of tables) {
    for (const change of table.changes) placed.add(change.id)
  }

  for (const area of areas) {
    for (const change of area.changes) placed.add(change.id)
  }

  const unattributed = diff.changes.filter((change) => !placed.has(change.id))

  return {
    revision: after,
    comparison,
    diff,
    blocks,
    tables,
    areas,
    unattributed,
    counts: diff.counts,
    changedBlockCount: blocks.filter((block) => block.changes.length > 0)
      .length,
    unchanged: diff.unchanged,
  }
}

export type DocumentLocation =
  | { kind: 'revision' }
  | { kind: 'block'; blockId: string }
  | { kind: 'table'; tableId: string }
  | { kind: 'sheet'; blockId: string; instanceId: string }
  | { kind: 'change'; changeId: string }

export type CommentOrphanReason =
  | 'anchored-to-another-revision'
  | 'comparison-changed'
  | 'change-not-in-comparison'
  | 'block-not-in-revision'
  | 'table-not-in-revision'
  | 'sheet-not-in-revision'

export interface DocumentCommentAnchor {
  comment: CommentWire
  replies: CommentWire[]
  resolved: boolean

  location?: DocumentLocation

  orphanReason?: CommentOrphanReason

  anchoredRevisionId: string | null
}

export interface PlaceDocumentCommentsInput {
  document: RevisionDocument

  comments: readonly CommentWire[]

  revisionId: string | null

  comparisonRevisionId: string | null
}

export function placeDocumentComments({
  document,
  comments,
  revisionId,
  comparisonRevisionId,
}: PlaceDocumentCommentsInput): DocumentCommentAnchor[] {
  const roots = comments.filter((comment) => comment.parent_id === null)
  const repliesByRoot = new Map<string, CommentWire[]>()

  for (const comment of comments) {
    if (comment.parent_id === null) continue
    const list = repliesByRoot.get(comment.root_id) ?? []
    list.push(comment)
    repliesByRoot.set(comment.root_id, list)
  }

  const blockIds = new Set(document.blocks.map((block) => block.id))

  const tableIdsInRevision = new Set(
    document.revision.scientificTables.map((table) => String(table.id)),
  )

  const evidenceByInstance = new Map<string, string>()

  for (const evidence of document.revision.sheetEvidence ?? []) {
    evidenceByInstance.set(evidence.instanceId, evidence.blockId)
  }

  const changeIds = new Set(document.diff.changes.map((change) => change.id))

  const anchors: DocumentCommentAnchor[] = []

  for (const comment of roots) {
    const replies = (repliesByRoot.get(comment.root_id) ?? []).sort((a, b) =>
      a.created_at.localeCompare(b.created_at),
    )

    const anchor: DocumentCommentAnchor = {
      comment,
      replies,
      resolved: comment.state === 'resolved',
      anchoredRevisionId: comment.revision_id,
    }

    const target = comment.target
    let location: DocumentLocation | undefined
    let orphanReason: CommentOrphanReason | undefined

    if (revisionId !== null && comment.revision_id !== revisionId) {
      orphanReason = 'anchored-to-another-revision'
    } else if (comment.target_kind === 'revision') {
      location = { kind: 'revision' }
    } else if (comment.target_kind === 'block') {
      const id = asString(target.blockId)

      if (id && blockIds.has(id)) location = { kind: 'block', blockId: id }
      else orphanReason = 'block-not-in-revision'
    } else if (comment.target_kind === 'table_region') {
      const id = asString(target.tableId)

      if (id && tableIdsInRevision.has(id))
        location = { kind: 'table', tableId: id }
      else orphanReason = 'table-not-in-revision'
    } else if (
      comment.target_kind === 'sheet_cell' ||
      comment.target_kind === 'sheet_row' ||
      comment.target_kind === 'sheet_range'
    ) {
      const instanceId = asString(target.instanceId)

      const blockIdForSheet = instanceId
        ? evidenceByInstance.get(instanceId)
        : undefined

      if (instanceId && blockIdForSheet) {
        location = { kind: 'sheet', blockId: blockIdForSheet, instanceId }
      } else {
        orphanReason = 'sheet-not-in-revision'
      }
    } else {
      const comparison = asString(target.comparisonRevisionId)
      const changeId = asString(target.changeId)

      if (comparison === null || comparison !== comparisonRevisionId) {
        orphanReason = 'comparison-changed'
      } else if (!changeId || !changeIds.has(changeId)) {
        orphanReason = 'change-not-in-comparison'
      } else {
        location = { kind: 'change', changeId }
      }
    }

    if (location) anchor.location = location

    if (orphanReason) anchor.orphanReason = orphanReason
    anchors.push(anchor)
  }

  return anchors
}

export function isPlaced(
  anchor: DocumentCommentAnchor,
): anchor is DocumentCommentAnchor & { location: DocumentLocation } {
  return anchor.location !== undefined
}

export const ORPHAN_REASON_TEXT: Record<CommentOrphanReason, string> = {
  'anchored-to-another-revision': t(
    'projects.revisionDocument.anchoredToAnEarlierRevision',
  ),
  'comparison-changed': t(
    'projects.revisionDocument.writtenAgainstADifferentComparison',
  ),
  'change-not-in-comparison': t(
    'projects.revisionDocument.theChangeItReferredTo',
  ),
  'block-not-in-revision': t('projects.revisionDocument.theBlockItReferredTo'),
  'table-not-in-revision': t('projects.revisionDocument.theTableItReferredTo'),
  'sheet-not-in-revision': t(
    'projects.revisionDocument.theFrozenSheetItReferred',
  ),
}
