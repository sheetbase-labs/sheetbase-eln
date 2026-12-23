import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { z } from 'zod'

import type { ClientPortalRecordDocument } from '#/lib/client-portal'
import {
  formatFrozenCell,
  frozenSheetGridFromEvidence,
} from '#/lib/frozen-sheet-grid'
import { headlinesOf } from '#/components/notebook/analysis-headlines'
import { limitNoteText } from '#/lib/censored-value'
import type { LimitNote } from '#/lib/censored-value'
import type { AnalysisResult } from '#/lib/analysis-definition'
import { sheetEvidenceFromEnvelope } from '#/lib/sheet-evidence'
import { formatDate } from '#/lib/format-date'

const PAGE_WIDTH = 595.28
const PAGE_HEIGHT = 841.89
const MARGIN = 56
const BODY_CHARS = 92

const ink = rgb(0.07, 0.08, 0.1)
const muted = rgb(0.42, 0.45, 0.5)
const rule = rgb(0.85, 0.86, 0.88)

const scientificTablesSchema = z.array(
  z.object({
    name: z.string(),
    columns: z.array(z.object({ field_name: z.string(), label: z.string() })),
    rows: z.array(z.record(z.string(), z.unknown())),
  }),
)

interface ProseNode {
  text?: string
  content?: ProseNode[]
}

type ProseContent = ProseNode | ProseNode[]

const proseNode: z.ZodType<ProseNode> = z.lazy(() =>
  z.object({
    text: z.string().optional(),
    content: z.array(proseNode).optional(),
  }),
)

const proseDocument = z.object({ content: z.array(proseNode).optional() })

const proseBody = z.union([proseNode, z.array(proseNode)])

const frozenBlocks = z.array(
  z.object({
    payload: z.object({ doc: proseDocument.optional() }).optional(),
  }),
)

function nodeText(node: ProseContent | null | undefined): string {
  if (!node) return ''

  if (Array.isArray(node)) return node.map(nodeText).join('')

  return (node.text ?? '') + (node.content ?? []).map(nodeText).join('')
}

export function blockSnapshotLines(
  snapshot: ClientPortalRecordDocument['blockSnapshot'],
): string[] {
  const blocks = frozenBlocks.safeParse(snapshot)

  if (!blocks.success) return []
  const lines: string[] = []

  for (const block of blocks.data) {
    const doc = proseDocument.safeParse(block.payload?.doc)

    if (!doc.success) continue

    for (const node of doc.data.content ?? []) {
      const text = nodeText(node).replace(/\s+/g, ' ').trim()

      if (text) lines.push(text)
    }
  }

  return lines
}

function reportSectionLines(
  payload: ClientPortalRecordDocument['reportSections'][number]['payload'],
): string[] {
  const asText = z.string().safeParse(payload)

  if (asText.success) return asText.data.trim() ? [asText.data] : []

  if (payload === null || payload === undefined) return []

  const body = proseBody.safeParse(payload)

  const flattened = body.success
    ? nodeText(body.data).replace(/\s+/g, ' ').trim()
    : ''

  if (flattened) return [flattened]

  return [JSON.stringify(payload)]
}

function wrap(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let current = ''

  for (const word of words) {
    if (!current) {
      current = word
    } else if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`
    } else {
      lines.push(current)
      current = word
    }
  }

  if (current) lines.push(current)

  return lines.length ? lines : ['']
}

const LOGO_MAX_HEIGHT = 40
const LOGO_MAX_WIDTH = 160

function asDate(value: string | null): string {
  if (!value) return '—'
  const parsed = Date.parse(value)

  if (Number.isNaN(parsed)) return '—'

  return formatDate(new Date(parsed))
}

const WIN_ANSI_FALLBACK = new Map<string, string>([
  ['\u2070', '^0'],
  ['\u00b9', '^1'],
  ['\u00b2', '^2'],
  ['\u00b3', '^3'],
  ['\u2074', '^4'],
  ['\u2075', '^5'],
  ['\u2076', '^6'],
  ['\u2077', '^7'],
  ['\u2078', '^8'],
  ['\u2079', '^9'],
  ['\u207b', '^-'],
  ['\u207a', '^+'],
  ['\u00d7', 'x'],
  ['\u00b5', 'u'],
  ['\u03bc', 'u'],
  ['\u2264', '<='],
  ['\u2265', '>='],
  ['\u2192', '->'],
  ['\u2013', '-'],
  ['\u2014', '-'],
  ['\u2018', "'"],
  ['\u2019', "'"],
  ['\u201c', '"'],
  ['\u201d', '"'],
  ['\u2026', '...'],
])

export function safeText(value: string): string {
  let out = ''

  for (const char of value) {
    const code = char.codePointAt(0) ?? 0

    if (code <= 0xff) {
      out += char
      continue
    }

    out += WIN_ANSI_FALLBACK.get(char) ?? ''
  }

  return out
}

const recordedAnalysisList = z.array(
  z.object({
    blockId: z.string(),
    status: z.enum(['computed', 'failed']),
    result: z.custom<AnalysisResult>().nullable(),
    limits: z.array(z.custom<LimitNote>()).catch([]),
    engineVersion: z.string(),
    error: z.string().nullable(),
    addedAfterSubmission: z.boolean(),
  }),
)

type RecordedAnalysisItem = z.infer<typeof recordedAnalysisList>[number]

/** The numbers recorded for a document's sheet analyses, ready to print. */
function printableAnalyses(items: RecordedAnalysisItem[]) {
  return items.map((item) => ({
    ...item,
    headlines: item.result ? headlinesOf(item.result) : [],
    limitNotes: item.limits.map(limitNoteText),
  }))
}

export async function renderClientPortalRecordPdf(
  doc: ClientPortalRecordDocument,
  render: { logo?: { bytes: Uint8Array; mediaType: string } | null } = {},
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.setTitle(`${doc.identifier} - ${doc.title}`)
  pdf.setProducer('Sheetbase client portal')
  pdf.setCreationDate(new Date(0))

  const [regular, bold, mono] = await Promise.all([
    pdf.embedFont(StandardFonts.Helvetica),
    pdf.embedFont(StandardFonts.HelveticaBold),
    pdf.embedFont(StandardFonts.Courier),
  ])

  let page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT])
  let y = PAGE_HEIGHT - MARGIN

  const ensureSpace = (needed: number): void => {
    if (y - needed < MARGIN) {
      page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT])
      y = PAGE_HEIGHT - MARGIN
    }
  }

  const text = (
    value: string,
    options: { font?: typeof regular; size?: number; color?: typeof ink } = {},
  ): void => {
    const font = options.font ?? regular
    const size = options.size ?? 10.5

    for (const line of wrap(safeText(value), BODY_CHARS)) {
      ensureSpace(size + 4)
      page.drawText(line, {
        x: MARGIN,
        y,
        size,
        font,
        color: options.color ?? ink,
      })
      y -= size + 4
    }
  }

  const heading = (value: string): void => {
    ensureSpace(26)
    y -= 6
    page.drawText(safeText(value), {
      x: MARGIN,
      y,
      size: 13,
      font: bold,
      color: ink,
    })
    y -= 18
  }

  const logoImage = render.logo
    ? await (
        render.logo.mediaType === 'image/png'
          ? pdf.embedPng(render.logo.bytes)
          : pdf.embedJpg(render.logo.bytes)
      ).catch(() => null)
    : null

  if (logoImage) {
    const scale = Math.min(
      LOGO_MAX_HEIGHT / logoImage.height,
      LOGO_MAX_WIDTH / logoImage.width,
    )

    const width = logoImage.width * scale
    const height = logoImage.height * scale
    page.drawImage(logoImage, { x: MARGIN, y: y - height + 9, width, height })
    y -= height + 8
  }

  page.drawText('Sheetbase · approved record', {
    x: MARGIN,
    y,
    size: 9,
    font: regular,
    color: muted,
  })
  y -= 22
  heading(`${doc.identifier} — ${doc.title}`)
  text(`Project: ${doc.projectTitle}`, { color: muted, size: 10 })
  text(
    doc.approvedAt ? `Approved ${asDate(doc.approvedAt)}` : 'Approved record',
    { color: muted, size: 10 },
  )

  if (doc.verificationCode) {
    text(`Verification code: ${doc.verificationCode}`, { font: mono, size: 11 })
  }

  ensureSpace(12)
  page.drawLine({
    start: { x: MARGIN, y: y - 4 },
    end: { x: PAGE_WIDTH - MARGIN, y: y - 4 },
    thickness: 0.5,
    color: rule,
  })
  y -= 18

  if (doc.kind === 'report' && doc.reportSections.length) {
    heading('Report sections')

    for (const section of doc.reportSections) {
      text(section.title, { font: bold, size: 10.5 })

      if (section.description) text(section.description, { size: 10 })

      for (const line of reportSectionLines(section.payload)) {
        text(line, { size: 10, color: muted })
      }

      y -= 6
    }
  } else {
    heading('Content')
    const lines = blockSnapshotLines(doc.blockSnapshot)

    if (lines.length) {
      for (const line of lines) text(line)
    } else {
      text('No frozen content is attached to this document.', { color: muted })
    }

    const tables = scientificTablesSchema.safeParse(doc.scientificTables ?? [])

    if (!tables.success) {
      text('Frozen scientific table evidence could not be read.', {
        color: muted,
      })
    } else {
      for (const table of tables.data) {
        heading(`Frozen table: ${table.name}`)
        text(table.columns.map((column) => column.label).join(' | '), {
          font: bold,
        })

        for (const row of table.rows) {
          text(
            table.columns
              .map(
                (column) =>
                  `${column.label}: ${formatFrozenCell(row[column.field_name])}`,
              )
              .join(' | '),
          )
        }
      }
    }

    for (const evidence of sheetEvidenceFromEnvelope({
      sheetEvidence: doc.sheetEvidence,
    }).values()) {
      const grid = frozenSheetGridFromEvidence(evidence)
      heading(`Frozen Sheet: ${evidence.blockId}`)
      text(`Instance revision: ${evidence.instanceRevision}`, {
        size: 10,
        color: muted,
      })
      text(grid.columns.map((column) => column.label).join(' | '), {
        font: bold,
      })

      for (const row of grid.rows) {
        text(
          grid.columns
            .map((column, index) => `${column.label}: ${row[index] ?? ''}`)
            .join(' | '),
        )
      }
    }

    for (const recorded of printableAnalyses(
      recordedAnalysisList.catch([]).parse(doc.analysisResults),
    )) {
      heading(`Recorded analysis: ${recorded.blockId}`)

      text(
        recorded.addedAfterSubmission
          ? `Added after submission (${recorded.engineVersion}); the signed record is unchanged.`
          : `Recorded at submission (${recorded.engineVersion}).`,
        { size: 10, color: muted },
      )

      if (recorded.status === 'failed') {
        text(recorded.error ?? 'The analysis could not be worked out.')
        continue
      }

      for (const headline of recorded.headlines) {
        if (headline.group) text(headline.group, { font: bold })

        if (headline.note) text(headline.note, { font: mono, size: 9 })

        for (const stat of headline.stats)
          text(
            `${stat.label}: ${stat.value}${stat.detail ? ` (${stat.detail})` : ''}`,
          )
      }

      for (const note of recorded.limitNotes)
        text(note, { size: 10, color: muted })
    }
  }

  page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT])
  y = PAGE_HEIGHT - MARGIN
  heading('Signature page')

  if (doc.signatures?.length) {
    for (const signature of doc.signatures) {
      heading(signature.signerName ?? 'Signer name not recorded')
      text(`Signature ID: ${signature.id}`, { font: mono, size: 9 })
      text(`Revision ID: ${signature.revisionId}`, { font: mono, size: 9 })
      text(`Signed at: ${signature.signedAt}`, { size: 10 })
      text(`Meaning: ${signature.signatureMeaning}`, { size: 10 })

      if (signature.authMethod === 'demo')
        text('Demo signature: made in the demo, not a real signature.', {
          font: bold,
          size: 10,
        })
      text('Signed revision integrity digest (SHA-256):', {
        size: 10,
        color: muted,
      })
      text(signature.integrityDigest, { font: mono, size: 9 })
    }
  } else {
    text('Immutable signature evidence is unavailable in this document.', {
      size: 10,
      color: muted,
    })
  }

  if (doc.integrityDigest) {
    text('Revision integrity digest (SHA-256):', { size: 10, color: muted })
    text(doc.integrityDigest, { font: mono, size: 9 })
  }

  if (doc.verificationCode) {
    text(
      `Verification code ${doc.verificationCode} is a short form of the integrity digest above. ` +
        "Check it against the CDMO's audit trail.",
      { size: 10 },
    )
  } else {
    text(
      'This document has no signed revision, so it has no verification code.',
      { size: 10, color: muted },
    )
  }

  pdf.setModificationDate(new Date(0))

  return await pdf.save()
}
