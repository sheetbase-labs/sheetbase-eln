import { z } from 'zod'

import type { DataClient } from '#/lib/data-client'
import { formatFrozenCell } from '#/lib/frozen-sheet-grid'
import type { NotebookBlock } from '#/lib/notebook-data'
import { payloadText } from '#/lib/reports'
import type { EvidenceChoice, ReportSection } from '#/lib/reports'

const payloadSchema = z.record(z.string(), z.json())
const textValue = z.string().trim().catch('')

const columnsSchema = z
  .array(z.object({ label: z.string().catch('') }))
  .catch([])

const blockSchema = z.object({
  id: z.string(),
  type: z.string(),
  order: z.number().catch(0),
  version: z.number().catch(1),
  payloadSchemaVersion: z.number().catch(1),
  payload: payloadSchema.catch({}),
})

const recordSchema = z.object({
  id: z.string(),
  identifier: z.string(),
  title: z.string(),
  kind: z.string(),
  status: z.string(),
  revisions: z.array(
    z.object({
      id: z.string(),
      structure_version: z.number(),
      created_at: z.string(),
      block_snapshot: z.array(z.unknown()).catch([]),
      revision_sheet_evidence: z.array(
        z.object({
          block_id: z.string(),
          columns: columnsSchema,
        }),
      ),
    }),
  ),
})

/** One result a report can quote: a table, chart, value, conclusion or text. */
export interface EvidenceItem {
  blockId: string
  type: string
  /** What it is called, and what the report calls it once added. */
  label: string
  detail: string
  block: NotebookBlock
}

export interface EvidenceRecord {
  id: string
  identifier: string
  title: string
  kind: string
  status: string
  revisionId: string
  version: number
  submittedAt: string
  items: EvidenceItem[]
}

/** Kinds of block that carry a result, before those that only describe work. */
const RESULT_TYPES = new Set([
  'sheet',
  'table',
  'chart',
  'analysis',
  'metric',
  'conclusion',
  'plate_map',
  'plate_run',
  'file',
])

export function isResultBlock(type: string): boolean {
  return RESULT_TYPES.has(type)
}

interface SheetHeader {
  columns: z.infer<typeof columnsSchema>
}

function headingOf(block: z.infer<typeof blockSchema>): string {
  const doc = z
    .object({
      content: z.array(
        z.object({ type: z.string(), content: z.json().optional() }),
      ),
    })
    .safeParse(block.payload.doc)

  if (!doc.success) return ''

  const heading = doc.data.content
    .filter((node) => node.type === 'heading')
    .at(-1)

  return heading?.content ? payloadText(heading.content) : ''
}

function describe(
  block: z.infer<typeof blockSchema>,
  heading: string,
  sheet: SheetHeader | undefined,
): Pick<EvidenceItem, 'label' | 'detail'> {
  const { payload } = block
  const title = textValue.parse(payload.title)

  switch (block.type) {
    case 'metric':
      return {
        label: textValue.parse(payload.label) || 'Value',
        detail:
          `${formatFrozenCell(payload.value)} ${textValue.parse(payload.unit)}`.trim(),
      }
    case 'conclusion':
      return { label: 'Conclusion', detail: textValue.parse(payload.text) }
    case 'sheet': {
      const names = sheet?.columns.map((c) => c.label).filter(Boolean) ?? []

      return {
        label: names.slice(1).join(', ') || heading || 'Table',
        detail: names.join(' · '),
      }
    }

    default:
      return {
        label: title || heading || block.type.replaceAll('_', ' '),
        detail: payloadText(payload),
      }
  }
}

/** How many experiments the results panel lists before a search. */
export const EVIDENCE_LIMIT = 40

const EXPERIMENTS = 'kind=eq.experiment&deleted_at=is.null'

function inProject(projectId: string | null): string {
  return projectId ? `&project_id=eq.${projectId}` : ''
}

function matching(q: string): string {
  const words = q.replace(/["\\*(),]/g, ' ').trim()

  if (!words) return ''
  const like = encodeURIComponent(`"*${words}*"`)

  return `&or=(identifier.ilike.${like},title.ilike.${like})`
}

export interface SubmittedRecord {
  id: string
  identifier: string
  title: string
  project_id: string | null
}

/**
 * The experiments a report can start from: those with a submitted version, in
 * one project or among those already chosen.
 */
export async function fetchSubmittedRecords(
  client: DataClient,
  within: { projectId: string | null } | { ids: readonly string[] },
): Promise<SubmittedRecord[]> {
  const scope =
    'ids' in within
      ? `&id=in.(${within.ids.join(',')})`
      : inProject(within.projectId)

  return client.list<SubmittedRecord>(
    'records',
    `?select=id,identifier,title,project_id,revisions!revisions_record_id_records_id_fk!inner(id)&revisions.limit=1&${EXPERIMENTS}${scope}&order=updated_at.desc&limit=500`,
  )
}

/** The project's latest submitted results, most recently changed first. */
export async function fetchProjectEvidence(
  client: DataClient,
  projectId: string | null,
  q = '',
): Promise<EvidenceRecord[]> {
  return fetchEvidence(
    client,
    `${EXPERIMENTS}${inProject(projectId)}${matching(q)}&order=updated_at.desc,id.asc&limit=${EVIDENCE_LIMIT}`,
  )
}

/** The latest submitted results of the experiments a report already quotes. */
export async function fetchQuotedEvidence(
  client: DataClient,
  recordIds: readonly string[],
): Promise<EvidenceRecord[]> {
  if (recordIds.length === 0) return []

  return fetchEvidence(client, `id=in.(${recordIds.join(',')})`)
}

/** Names one result: a block's id alone can be in two experiments. */
export function resultKey(recordId: string, blockId: string): string {
  return `${recordId}:${blockId}`
}

export function evidenceChoice(
  record: EvidenceRecord,
  item: Pick<EvidenceItem, 'blockId' | 'type'>,
): EvidenceChoice {
  return {
    revisionId: record.revisionId,
    blockId: item.blockId,
    blockType: item.type,
    recordIdentifier: record.identifier,
    recordId: record.id,
    revisionVersion: record.version,
  }
}

/** Every experiment a report's sections take a result from. */
export function quotedRecordIds(sections: readonly ReportSection[]): string[] {
  const ids = sections.flatMap(({ sourceRef }) => [
    ...(sourceRef.recordId ? [sourceRef.recordId] : []),
    ...(sourceRef.comparison ?? []).map((version) => version.recordId),
  ])

  return [...new Set(ids)].sort()
}

export type EvidenceUpdate =
  | { kind: 'comparison'; recordIds: string[] }
  | { kind: 'result'; evidence: EvidenceChoice }

/** A newer submitted version that this section could show instead. */
export function evidenceUpdate(
  section: ReportSection,
  latest: ReadonlyMap<string, EvidenceRecord>,
): EvidenceUpdate | null {
  const { comparison, recordId, blockId, revisionVersion } = section.sourceRef

  if (comparison)
    return comparison.some(
      (version) =>
        (latest.get(version.recordId)?.version ?? 0) > version.revisionVersion,
    )
      ? {
          kind: 'comparison',
          recordIds: comparison.map((version) => version.recordId),
        }
      : null

  const record = latest.get(recordId ?? '')
  const item = record?.items.find((entry) => entry.blockId === blockId)

  if (!record || !item || record.version <= (revisionVersion ?? 0)) return null

  return { kind: 'result', evidence: evidenceChoice(record, item) }
}

async function fetchEvidence(
  client: DataClient,
  filter: string,
): Promise<EvidenceRecord[]> {
  const rows = await client.list<unknown>(
    'records',
    `?select=id,identifier,title,kind,status,revisions!revisions_record_id_records_id_fk!inner(id,structure_version,created_at,block_snapshot,revision_sheet_evidence(block_id,columns:composed_grid->columns))&revisions.order=created_at.desc&revisions.limit=1&${filter}`,
  )

  return rows.flatMap((row) => {
    const parsed = recordSchema.safeParse(row)
    const revision = parsed.success ? parsed.data.revisions.at(0) : undefined

    if (!parsed.success || !revision) return []

    const sheets = new Map(
      revision.revision_sheet_evidence.map((s) => [s.block_id, s]),
    )

    const blocks = revision.block_snapshot
      .flatMap((raw) => {
        const block = blockSchema.safeParse(raw)

        return block.success ? [block.data] : []
      })
      .sort((a, b) => a.order - b.order)

    let heading = ''

    const items = blocks.map((block): EvidenceItem => {
      const own = headingOf(block)

      if (own) heading = own

      return {
        blockId: block.id,
        type: block.type,
        ...describe(block, heading, sheets.get(block.id)),
        block: { ...block, recordId: parsed.data.id },
      }
    })

    return [
      {
        id: parsed.data.id,
        identifier: parsed.data.identifier,
        title: parsed.data.title,
        kind: parsed.data.kind,
        status: parsed.data.status,
        revisionId: revision.id,
        version: revision.structure_version,
        submittedAt: revision.created_at,
        items,
      },
    ]
  })
}
