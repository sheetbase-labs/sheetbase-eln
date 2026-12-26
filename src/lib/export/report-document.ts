import { z } from 'zod'

import { t } from '#/copy'
import { fingerprint } from '#/lib/reports'
import {
  blockParts,
  comparisonTable,
  richTextParts,
  writtenParts,
} from './report-parts'
import type { ReportPart, ReportPicture } from './report-parts'
import { isRichTextPayload } from '#/lib/blocks/rich-text-data'
import { markdownToRichText } from '#/lib/blocks/rich-text-markdown'
import type { PdfFigure } from './chart-figure'

export interface ReportDocumentSection {
  /** Empty for a block that has no heading of its own. */
  title: string
  parts: ReportPart[]
}

export interface ReportDocument {
  identifier: string
  version: number
  title: string
  subtitle: string | null
  fingerprint: string
  generatedAt: string | null
  sections: ReportDocumentSection[]
}

const sectionSchema = z.object({
  sectionId: z.string().catch(''),
  title: z.string().catch(''),
  description: z.string().nullable().catch(null),
  sourceType: z.string().catch('free_text'),
  sourceRevisionId: z.string().nullable().catch(null),
  sourceRef: z
    .object({
      blockId: z.string().optional(),
      recordIdentifier: z.string().optional(),
      revisionVersion: z.number().optional(),
    })
    .catch({}),
  frozenPayload: z
    .object({
      block: z
        .object({
          id: z.string().optional(),
          type: z.string(),
          payload: z.record(z.string(), z.json()).catch({}),
        })
        .optional()
        .catch(undefined),
      sheet: z.json().optional(),
      analysisResult: z.json().optional(),
      comparison: z.json().optional(),
    })
    .catch({}),
  content: z
    .object({
      type: z.string(),
      payload: z.record(z.string(), z.json()),
    })
    // Text that can't be read prints as the section's own words instead.
    .refine(
      ({ type, payload }) => type !== 'rich_text' || isRichTextPayload(payload),
    )
    .nullish()
    .catch(null),
})

const inputsSchema = z.object({
  reportVersion: z.number().catch(1),
  documentIdentifier: z.string().catch(''),
  title: z.string().catch(''),
  subtitle: z.string().nullable().catch(null),
  sections: z.array(sectionSchema).catch([]),
})

export type ReportInputs = z.infer<typeof inputsSchema>

export type ReportInputSection = z.infer<typeof sectionSchema>

/** What a generation was made from: everything the report shows. */
export function reportInputs<Value>(value: Value): ReportInputs {
  return inputsSchema.parse(value ?? {})
}

/** Sheets that a report made before sections kept their tables leaves out. */
export function missingSheets(inputs: ReportInputs) {
  return inputs.sections.flatMap((section) => {
    const { block, sheet } = section.frozenPayload

    return block?.type === 'sheet' &&
      !sheet &&
      block.id &&
      section.sourceRevisionId
      ? [{ revisionId: section.sourceRevisionId, blockId: block.id }]
      : []
  })
}

export function sheetKey(revisionId: string, blockId: string): string {
  return `${revisionId}:${blockId}`
}

interface ReportEvidence {
  figures?: ReadonlyMap<string, PdfFigure>
  sheets?: ReadonlyMap<string, unknown>
  /** Picture files, by the id of the block that shows them. */
  pictures?: ReadonlyMap<string, ReportPicture>
}

/** Every file block a report shows: its own, and those it quotes. */
export function fileBlocks(inputs: Pick<ReportInputs, 'sections'>) {
  return inputs.sections.flatMap(({ sectionId, content, frozenPayload }) =>
    [content ? { ...content, id: sectionId } : frozenPayload.block].filter(
      (block) => block?.type === 'file',
    ),
  )
}

/** Each section's words, tables and pictures, numbered as they appear. */
export function documentSections(
  inputs: Pick<ReportInputs, 'sections'>,
  evidence: ReportEvidence = {},
): ReportDocumentSection[] {
  const numbers = { table: 0, figure: 0 }

  return inputs.sections.map((section): ReportDocumentSection => {
    if (section.content)
      return {
        title: '',
        parts: writtenParts(section.content, {
          picture: evidence.pictures?.get(section.sectionId),
        }),
      }

    const { block, comparison, analysisResult } = section.frozenPayload
    const { recordIdentifier, revisionVersion } = section.sourceRef

    const sheet =
      section.frozenPayload.sheet ??
      evidence.sheets?.get(
        sheetKey(section.sourceRevisionId ?? '', block?.id ?? ''),
      )

    const parts: ReportPart[] = section.description
      ? richTextParts(markdownToRichText(section.description))
      : []

    if (block)
      parts.push(
        ...blockParts(block, {
          sheet,
          analysisResult,
          figure: evidence.figures?.get(block.id ?? ''),
          picture: evidence.pictures?.get(block.id ?? ''),
        }),
      )
    else if (comparison) parts.push(comparisonTable(comparison))
    else if (section.sourceType !== 'free_text')
      parts.push({
        kind: 'note',
        text: t('projects.reports.section.sourceMissing'),
      })

    const kind = parts.find(
      (part) => part.kind === 'table' || part.kind === 'figure',
    )?.kind

    const caption =
      kind === 'table'
        ? `Table ${++numbers.table}`
        : kind === 'figure'
          ? `Figure ${++numbers.figure}`
          : ''

    const source = recordIdentifier
      ? `From ${recordIdentifier}${revisionVersion ? `, version ${revisionVersion}` : ''}`
      : ''

    if (caption || source)
      parts.push({ kind: 'caption', label: caption, text: source })

    return { title: section.title, parts }
  })
}

export function reportDocument(
  inputs: ReportInputs,
  info: { checksum: string; generatedAt: string | null },
  evidence: ReportEvidence = {},
): ReportDocument {
  return {
    identifier: inputs.documentIdentifier,
    version: inputs.reportVersion,
    title: inputs.title || 'Report',
    subtitle: inputs.subtitle,
    fingerprint: fingerprint(info.checksum),
    generatedAt: info.generatedAt,
    sections: documentSections(inputs, evidence),
  }
}

/** What every page of a printed report says at the bottom. */
export function reportFooter(doc: ReportDocument): string {
  return [
    doc.identifier,
    `version ${doc.version}`,
    `fingerprint ${doc.fingerprint}`,
  ].join('  ·  ')
}

export const REPORT_FORMATS = ['docx', 'pdf', 'html'] as const

export type ReportFormat = (typeof REPORT_FORMATS)[number]

export const REPORT_CONTENT_TYPES: Readonly<Record<ReportFormat, string>> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
  html: 'text/html; charset=utf-8',
}

export function reportFileName(
  identifier: string,
  version: number,
  format: ReportFormat,
): string {
  const safe = identifier
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')

  return `${safe || 'report'}-v${version}.${format}`
}
