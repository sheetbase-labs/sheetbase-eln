import { z } from 'zod'

import { AI_CONTEXT_VERSION } from './ai-context'
import type { AiContextEnvelope } from './ai-context'
import type { AiCitation } from './ai-retrieval'
import type {
  AssistCitation,
  AssistPhrasing,
  PageAiRunner,
} from './assist-explain'
import { toPhrasing } from './assist-explain'
import { isRichTextPayload, richTextToPlainText, validateBlock } from './blocks'
import type { RichTextPayload, RichTextTextNode } from './blocks/rich-text-data'
import {
  CHART_SPEC_VERSION,
  CHART_TYPES_NULL_X,
  CHART_TYPES_REQUIRING_X,
  validateChartSpec,
} from './chart-spec'
import type { ChartSpec, ChartType } from './chart-spec'
import type { DataClient } from './data-client'
import type { ImportColumnMapping, ImportTargetField } from './import-mapping'
import { insertBlock } from './notebook-mutations'
import type { InsertBlockResult } from './notebook-mutations'

export const GENERATED_DRAFT_BADGE =
  'Generated draft — review before accepting.' as const

export interface AssistDraftMarking {
  badge: typeof GENERATED_DRAFT_BADGE

  assistance: true
}

interface AssistDraftBase {
  title: string

  summary: string

  citations: AssistCitation[]

  groundedFrom: string
  marking: AssistDraftMarking
}

export interface AssistTextDraftProposal extends AssistDraftBase {
  kind: 'notebook_text'

  draftText: string

  block: { type: 'rich_text'; payload: RichTextPayload }
}

export type ImportMappingConfidence = 'exact' | 'close' | 'none'

export interface ImportMappingSuggestion {
  source: string
  mapping: ImportColumnMapping
  confidence: ImportMappingConfidence

  reason: string
}

export interface AssistMappingProposal extends AssistDraftBase {
  kind: 'import_mapping'
  headers: string[]
  suggestions: ImportMappingSuggestion[]
  mappedCount: number
  ignoredCount: number
}

export interface AssistChartProposal extends AssistDraftBase {
  kind: 'chart_config'
  spec: ChartSpec

  rationale: string[]
}

export type AssistDraftProposal =
  AssistTextDraftProposal | AssistMappingProposal | AssistChartProposal

const MARKING: AssistDraftMarking = {
  badge: GENERATED_DRAFT_BADGE,
  assistance: true,
}

export type AssistDraftContext = Pick<AiContextEnvelope, 'version' | 'objects'>

function envelopeCitations(
  envelope: AssistDraftContext | null | undefined,
  citations: AiCitation[] | null | undefined,
): AssistCitation[] {
  const out: AssistCitation[] = []

  const byId = new Map(
    (citations ?? []).map((citation) => [citation.stableId, citation]),
  )

  for (const object of envelope?.objects ?? []) {
    const citation = byId.get(object.id)
    out.push({
      label: `[${object.kind}:${object.id}] ${object.title}`,
      detail:
        `context envelope v${envelope?.version ?? '?'} · freshness ${object.freshness}` +
        ` · sections ${object.sections.map((section) => section.heading).join(', ') || 'none'}`,
      deepLink: citation?.deepLink ?? object.deepLink,
    })
  }

  for (const citation of citations ?? []) {
    if (envelope?.objects.some((object) => object.id === citation.stableId))
      continue
    out.push({
      label: `[${citation.kind}:${citation.stableId}] ${citation.title}`,
      detail:
        `retrieval citation · matched ${citation.matchedField}` +
        (citation.archived ? ' · archived' : ''),
      deepLink: citation.deepLink,
    })
  }

  return out
}

function textNode(text: string): RichTextTextNode {
  return { type: 'text', text }
}

function draftPayload(paragraphs: string[]): RichTextPayload {
  return {
    doc: {
      type: 'doc',
      content: paragraphs.map((text) => ({
        type: 'paragraph',
        content: [textNode(text)],
      })),
    },
  }
}

export function buildTextDraftProposal(input: {
  recordTitle: string
  focus?: string
  envelope?: AssistDraftContext | AiContextEnvelope | null
  citations?: AiCitation[] | null

  keyPoints?: string[]

  groundedFrom?: string
}): AssistTextDraftProposal | null {
  const cited = envelopeCitations(input.envelope, input.citations)

  if (cited.length === 0) return null

  const sourceLines = cited.map(
    (citation, index) => `${index + 1}. ${citation.label} — ${citation.detail}`,
  )

  const focus = input.focus?.trim()

  const keyPoints = (input.keyPoints ?? [])
    .map((point) => point.trim())
    .filter((point) => point.length > 0)

  const draftText = [
    `Draft summary for '${input.recordTitle}'.`,
    focus ? `Focus: ${focus}.` : null,
    keyPoints.length > 0 ? 'From the cited sources:' : null,
    ...keyPoints.map((point) => `— ${point}`),
    `Grounded in ${cited.length} cited source${cited.length === 1 ? '' : 's'}:`,
    ...sourceLines,
    'Review and edit after inserting — this draft restates the cited sources and adds no new claims.',
  ]
    .filter((line): line is string => line !== null)
    .join('\n')

  const payload = draftPayload([
    `Draft summary for '${input.recordTitle}'.`,
    focus ? `Focus: ${focus}.` : 'Grounded in the cited record context below.',
    ...(keyPoints.length > 0
      ? ['From the cited sources:', ...keyPoints.map((point) => `— ${point}`)]
      : []),
    ...sourceLines,
  ])

  if (!validateBlock({ type: 'rich_text', payload }).ok) return null

  return {
    kind: 'notebook_text',
    title: `Draft summary for '${input.recordTitle}'`,
    summary:
      `Inserts one rich_text block drafted from ${cited.length} cited source` +
      `${cited.length === 1 ? '' : 's'} via the canonical block insert. ` +
      'Nothing is written until Accept.',
    draftText,
    block: { type: 'rich_text', payload },
    citations: cited,
    groundedFrom:
      input.groundedFrom ??
      'AI-01 context envelope sections + AI-02 retrieval citations (deterministic template, no model claims)',
    marking: MARKING,
  }
}

export async function acceptTextDraft(
  client: DataClient,
  args: {
    recordId: string
    proposal: AssistTextDraftProposal
    afterBlockId?: string
    expectedStructureVersion?: number
  },
): Promise<InsertBlockResult> {
  const validation = validateBlock({
    type: args.proposal.block.type,
    payload: z.record(z.string(), z.json()).parse(args.proposal.block.payload),
  })

  if (!validation.ok) {
    throw new Error(
      `Draft failed block validation: ${validation.errors.map((error) => error.message).join(' ')}`,
    )
  }

  return insertBlock(client, {
    recordId: args.recordId,
    type: args.proposal.block.type,
    payload: z.record(z.string(), z.json()).parse(args.proposal.block.payload),
    afterBlockId: args.afterBlockId,
    expectedStructureVersion: args.expectedStructureVersion,
  })
}

export const MAX_DRAFT_SOURCE_BLOCKS = 20 as const

export const MAX_DRAFT_CHARS_PER_BLOCK = 500 as const

export interface NotebookBlocksSummary {
  context: AssistDraftContext
  keyPoints: string[]
  groundedFrom: string
}

export function summariseNotebookBlocks(input: {
  recordId: string
  title: string
  deepLink: string
  blocks: Array<{ id: string; type: string; payload: unknown }>
  maxBlocks?: number
  maxCharsPerBlock?: number
}): NotebookBlocksSummary {
  const maxBlocks = input.maxBlocks ?? MAX_DRAFT_SOURCE_BLOCKS
  const maxChars = input.maxCharsPerBlock ?? MAX_DRAFT_CHARS_PER_BLOCK
  const taken = input.blocks.slice(0, maxBlocks)

  const bodies = taken.map((block) => {
    if (!isRichTextPayload(block.payload))
      return `(${block.type} block — no text summary)`
    const text = richTextToPlainText(block.payload).trim()

    return text.length <= maxChars
      ? text
      : `${text.slice(0, maxChars).trimEnd()}…`
  })

  const sections = bodies.map((body, index) => ({
    heading: `${taken[index]?.type ?? 'unknown'} block ${index + 1}`,
    body,
    truncated: body.endsWith('…'),
  }))

  if (input.blocks.length > taken.length) {
    sections.push({
      heading: 'Truncation',
      body: `${input.blocks.length - taken.length} further block(s) omitted from this summary.`,
      truncated: false,
    })
  }

  return {
    context: {
      version: AI_CONTEXT_VERSION,
      objects: [
        {
          kind: 'notebook',
          id: input.recordId,
          title: input.title,
          deepLink: input.deepLink,
          freshness: 'live',
          pins: [],
          sections,
          truncated: input.blocks.length > taken.length,
        },
      ],
    },
    keyPoints: bodies
      .map((body) => body.trim())
      .filter((body) => body.length > 0 && !body.startsWith('('))
      .slice(0, 8),
    groundedFrom:
      'visible notebook blocks (local deterministic summary of already-loaded rows, no new reads, no model claims)',
  }
}

function normalise(value: string): string {
  return value.trim().toLowerCase()
}

function normalisedAlnum(value: string): string {
  return normalise(value).replace(/[^a-z0-9]/g, '')
}

function exactTarget(
  source: string,
  fields: ImportTargetField[],
): ImportTargetField | null {
  const wanted = normalise(source)

  return (
    fields.find((field) =>
      [field.label, field.key, field.id]
        .flatMap((value) => (value ? [normalise(String(value))] : []))
        .includes(wanted),
    ) ?? null
  )
}

function closeTarget(
  source: string,
  fields: ImportTargetField[],
): { field: ImportTargetField; reason: string } | null {
  const flat = normalisedAlnum(source)

  if (flat.length === 0) return null

  for (const field of fields) {
    const labels = [field.label, field.key, field.id].flatMap((value) =>
      value ? [normalisedAlnum(String(value))] : [],
    )

    if (labels.includes(flat)) {
      return {
        field,
        reason: `Headers differ only by separators or case ('${source}' ≈ '${field.label}').`,
      }
    }
  }

  for (const field of fields) {
    const labelTokens = normalise(String(field.label))
      .split(/[^a-z0-9]+/g)
      .filter((token) => token.length >= 3)

    const sourceTokens = normalise(source)
      .split(/[^a-z0-9]+/g)
      .filter((token) => token.length >= 3)

    const sourceTokenSet = new Set(sourceTokens)

    const hit = labelTokens.find(
      (token) =>
        sourceTokenSet.has(token) ||
        sourceTokens.some(
          (candidate) => candidate.includes(token) || token.includes(candidate),
        ),
    )

    if (hit) {
      return {
        field,
        reason: `Header shares the token '${hit}' with '${field.label}' — confirm before accepting.`,
      }
    }
  }

  return null
}

export function suggestMappingProposal(
  headers: string[],
  fields: ImportTargetField[],
): AssistMappingProposal {
  const suggestions: ImportMappingSuggestion[] = headers.map((source) => {
    const exact = exactTarget(source, fields)

    if (exact) {
      return {
        source,
        mapping: { source, kind: 'field', field: exact },
        confidence: 'exact' as const,
        reason: `Exact match on '${exact.label}' (label, key, or id, case-insensitive).`,
      }
    }

    const close = closeTarget(source, fields)

    if (close) {
      return {
        source,
        mapping: { source, kind: 'field', field: close.field },
        confidence: 'close' as const,
        reason: close.reason,
      }
    }

    return {
      source,
      mapping: { source, kind: 'ignore' },
      confidence: 'none' as const,
      reason:
        'No matching target field — the column will be ignored unless mapped by hand.',
    }
  })

  const mappedCount = suggestions.filter(
    (suggestion) => suggestion.mapping.kind === 'field',
  ).length

  return {
    kind: 'import_mapping',
    title: `Suggested field mapping for ${headers.length} column${headers.length === 1 ? '' : 's'}`,
    summary:
      `${mappedCount} of ${headers.length} columns map to target fields ` +
      `(${headers.length - mappedCount} ignored). ` +
      'Review each suggestion, then apply through the ordinary import commit. Nothing is written until Accept.',
    headers: [...headers],
    suggestions,
    mappedCount,
    ignoredCount: headers.length - mappedCount,
    citations: [
      {
        label: 'Import target schema',
        detail: `target fields ${fields.map((field) => `'${field.label}'`).join(', ') || 'none'}`,
      },
    ],
    groundedFrom:
      'import-mapping suggester (exact label/key/id match) + deterministic close-match over the pinned target schema',
    marking: MARKING,
  }
}

export function applyMappingProposal(
  proposal: AssistMappingProposal,
): ImportColumnMapping[] {
  return proposal.suggestions.map((suggestion) => suggestion.mapping)
}

export interface AssistChartField {
  fieldId: string
  label: string
  logicalType: string
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  )
}

function isNumericType(logicalType: string): boolean {
  return ['number', 'numeric', 'integer', 'float', 'decimal'].includes(
    logicalType.trim().toLowerCase(),
  )
}

export function proposeChartSpec(input: {
  datasetId: string
  fields: AssistChartField[]
  preferredType?: ChartType
}): AssistChartProposal | null {
  if (!isUuid(input.datasetId)) return null

  const fields = input.fields.filter((field) => isUuid(field.fieldId))

  if (fields.length === 0) return null
  const first = fields[0]
  const numerics = fields.filter((field) => isNumericType(field.logicalType))
  const categories = fields.filter((field) => !isNumericType(field.logicalType))
  const y = numerics[0] ?? first
  const x = categories.find((field) => field.fieldId !== y.fieldId) ?? null

  if (input.preferredType !== undefined) {
    const type = input.preferredType
    const needsX = CHART_TYPES_REQUIRING_X.includes(type)
    const nullsX = CHART_TYPES_NULL_X.includes(type)

    if (needsX && !x) return null
    const boundX = nullsX ? null : (x ?? secondNumeric(numerics, y))

    if (!nullsX && !boundX) return null

    return buildChartProposal(
      input.datasetId,
      type,
      boundX,
      y,
      [
        `Type ${type}: requested explicitly; bindings follow the validator's x/y rules.`,
        boundX
          ? `X binds '${boundX.label}' (${boundX.fieldId}); y binds '${y.label}' (${y.fieldId}).`
          : `Y binds '${y.label}' (${y.fieldId}); x stays null for ${type} charts.`,
      ],
      fields,
    )
  }

  if (x && isNumericType(y.logicalType)) {
    return buildChartProposal(
      input.datasetId,
      'bar',
      x,
      y,
      [
        `Type bar: categorical '${x.label}' against numeric '${y.label}'.`,
        `X binds '${x.label}' (${x.fieldId}); y binds '${y.label}' (${y.fieldId}).`,
      ],
      fields,
    )
  }

  const second = secondNumeric(numerics, y)

  if (second) {
    return buildChartProposal(
      input.datasetId,
      'scatter',
      second,
      y,
      [
        `Type scatter: two measured fields ('${y.label}' vs '${second.label}') plot pairwise.`,
        `X binds '${second.label}' (${second.fieldId}); y binds '${y.label}' (${y.fieldId}).`,
      ],
      fields,
    )
  }

  if (isNumericType(y.logicalType)) {
    return buildChartProposal(
      input.datasetId,
      'histogram',
      null,
      y,
      [
        `Type histogram: a single measured field ('${y.label}') is best summarised as a distribution.`,
        `Y binds '${y.label}' (${y.fieldId}); x stays null because histogram charts reject an x mapping.`,
      ],
      fields,
    )
  }

  return buildChartProposal(
    input.datasetId,
    'summary',
    null,
    y,
    [
      `Type summary: no plottable numeric pair, so the first field ('${y.label}') is summarised.`,
      `Y binds '${y.label}' (${y.fieldId}); x stays null.`,
    ],
    fields,
  )
}

export function proposeChartSpecFromChoice(input: {
  datasetId: string
  fields: AssistChartField[]
  type: ChartType
  xFieldId: string | null
  yFieldId: string
  reason?: string
}): AssistChartProposal | null {
  if (!isUuid(input.datasetId)) return null
  const fields = input.fields.filter((field) => isUuid(field.fieldId))
  const y = fields.find((field) => field.fieldId === input.yFieldId)

  if (!y) return null
  const nullsX = CHART_TYPES_NULL_X.includes(input.type)

  const x = nullsX
    ? null
    : (fields.find((field) => field.fieldId === input.xFieldId) ?? null)

  if (!nullsX && !x) return null

  return buildChartProposal(
    input.datasetId,
    input.type,
    x,
    y,
    [
      input.reason || `Type ${input.type} suggested for these fields.`,
      x
        ? `X binds '${x.label}' (${x.fieldId}); y binds '${y.label}' (${y.fieldId}).`
        : `Y binds '${y.label}' (${y.fieldId}); x stays null for ${input.type} charts.`,
    ],
    fields,
  )
}

function secondNumeric(
  numerics: AssistChartField[],
  y: AssistChartField,
): AssistChartField | null {
  return numerics.find((field) => field.fieldId !== y.fieldId) ?? null
}

function buildChartProposal(
  datasetId: string,
  type: ChartType,
  x: AssistChartField | null,
  y: AssistChartField,
  rationale: string[],
  fields: AssistChartField[],
): AssistChartProposal | null {
  const spec: ChartSpec = {
    specVersion: CHART_SPEC_VERSION,
    type,
    datasets: [{ datasetId }],
    fields: {
      x: x ? { fieldId: x.fieldId } : null,
      y: { fieldId: y.fieldId },
      series: null,
      color: null,
      size: null,
      facet: null,
    },
    filters: [],
    transformations: [],
    typeParams: {},
    display: {
      axes: { x: { scale: 'linear' }, y: { scale: 'linear' } },
      series: [],
    },
    overlays: { errorBars: null },
  }

  if (validateChartSpec(spec).length > 0) return null

  return {
    kind: 'chart_config',
    title: `Proposed ${type} chart`,
    summary:
      `Loads a ${type} spec into the chart configurator (x: ` +
      `${x ? `'${x.label}'` : 'none'}, y: '${y.label}'). ` +
      'Preview in the renderer, then apply. Nothing is written until Accept.',
    spec,
    rationale,
    citations: [
      {
        label: 'Dataset schema fields',
        detail: `dataset ${datasetId} · fields ${fields.map((field) => `'${field.label}' (${field.logicalType})`).join(', ')}`,
      },
      {
        label: 'Chart spec validator',
        detail:
          'chart-spec validation kernel (validateChartSpec, spec v1) · proposed spec passes with zero errors',
      },
    ],
    groundedFrom:
      'canonical dataset schema fields + chart-spec validators (deterministic type/binding rules, no model claims)',
    marking: MARKING,
  }
}

export async function phraseDraft(
  proposal: AssistDraftProposal,
  run: PageAiRunner,
): Promise<AssistPhrasing | null> {
  const text = [proposal.title, proposal.summary]
    .concat(
      proposal.kind === 'chart_config'
        ? proposal.rationale
        : proposal.kind === 'import_mapping'
          ? proposal.suggestions.map(
              (suggestion) => `${suggestion.source}: ${suggestion.reason}`,
            )
          : [proposal.draftText],
    )
    .join('\n')

  return toPhrasing(
    await run({
      task: 'draft',
      instruction:
        'Say what this proposal does in two or three plain sentences.',
      text,
    }),
  )
}
