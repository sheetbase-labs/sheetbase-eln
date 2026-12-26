import { z } from 'zod'

import {
  CONCLUSION_VERDICT_LABELS,
  conclusionVerdictOf,
} from '#/lib/conclusion-block'
import { formatNumber } from '#/lib/format-numbers'
import {
  formatFrozenCell,
  frozenSheetGridFromEvidence,
} from '#/lib/frozen-sheet-grid'
import { COMPARISON_COLUMNS, reportComparison } from '#/lib/report-comparison'
import { sheetEvidenceFromEnvelope } from '#/lib/sheet-evidence'
import type { PdfFigure } from './chart-figure'
import { printableAnalyses, recordedAnalysisList } from './recorded-analyses'

export interface ReportRun {
  text: string
  bold?: boolean
  italic?: boolean
  code?: boolean
  raise?: 'sub' | 'sup'
}

export interface ReportTable {
  kind: 'table'
  columns: string[]
  rows: string[][]
  /** Columns that hold numbers, which line up on the right. */
  numeric: boolean[]
}

/** A picture file, redrawn as PNG so every kind of report can hold it. */
export interface ReportPicture {
  png: Uint8Array
  width: number
  height: number
}

export type ReportPart =
  | { kind: 'text'; runs: ReportRun[] }
  /** `top` for one that starts a section, as a section's title does. */
  | { kind: 'heading'; runs: ReportRun[]; top?: boolean }
  | { kind: 'item'; runs: ReportRun[]; marker: string; depth: number }
  | { kind: 'quote'; runs: ReportRun[] }
  | { kind: 'code'; text: string }
  | { kind: 'note'; text: string }
  | { kind: 'caption'; label: string; text: string }
  | { kind: 'figure'; figure: PdfFigure }
  | { kind: 'picture'; picture: ReportPicture; name: string }
  | ReportTable

interface ProseNode {
  type?: string
  attrs?: { level?: number }
  text?: string
  marks?: Array<{ type?: string }>
  content?: ProseNode[]
}

const proseNode: z.ZodType<ProseNode> = z.lazy(() =>
  z.object({
    type: z.string().optional(),
    attrs: z
      .looseObject({ level: z.number().optional().catch(undefined) })
      .optional()
      .catch(undefined),
    text: z.string().optional(),
    marks: z
      .array(z.object({ type: z.string().optional() }).loose())
      .optional(),
    content: z.array(proseNode).optional(),
  }),
)

const words = z
  .union([z.string(), z.number().transform(String)])
  .transform((value) => value.trim())
  .catch('')

const NUMBER = /^[-–−\d.,\s×⁰¹²³⁴⁵⁶⁷⁸⁹⁻<>±%]+$/

function runsOf(node: ProseNode): ReportRun[] {
  if (node.type === 'hardBreak') return [{ text: '\n' }]

  if (node.text !== undefined) {
    const marks = new Set((node.marks ?? []).map((mark) => mark.type))

    const run: ReportRun = { text: node.text }

    if (marks.has('bold')) run.bold = true

    if (marks.has('italic')) run.italic = true

    if (marks.has('code')) run.code = true

    if (marks.has('superscript')) run.raise = 'sup'

    if (marks.has('subscript')) run.raise = 'sub'

    return [run]
  }

  return (node.content ?? []).flatMap(runsOf)
}

const hasText = (runs: ReportRun[]) => runs.some((run) => run.text.trim())

function listParts(list: ProseNode, depth: number): ReportPart[] {
  return (list.content ?? []).flatMap((item, index) =>
    (item.content ?? []).flatMap((child, position): ReportPart[] =>
      child.type === 'bulletList' || child.type === 'orderedList'
        ? listParts(child, depth + 1)
        : [
            {
              kind: 'item',
              runs: runsOf(child),
              depth,
              marker:
                position > 0
                  ? ''
                  : list.type === 'orderedList'
                    ? `${index + 1}.`
                    : '•',
            },
          ],
    ),
  )
}

/** Headings sit below a section's title unless they start sections themselves. */
export function richTextParts<Doc>(doc: Doc, sections = false): ReportPart[] {
  const parsed = proseNode.safeParse(doc)

  if (!parsed.success) return []

  return (parsed.data.content ?? []).flatMap((node): ReportPart[] => {
    if (node.type === 'bulletList' || node.type === 'orderedList')
      return listParts(node, 0)

    const runs = runsOf(node)

    if (!hasText(runs)) return []

    if (node.type === 'codeBlock')
      return [{ kind: 'code', text: runs.map((run) => run.text).join('') }]

    if (node.type === 'heading')
      return [
        sections && (node.attrs?.level ?? 2) <= 2
          ? { kind: 'heading', runs, top: true }
          : { kind: 'heading', runs },
      ]

    return [{ kind: node.type === 'blockquote' ? 'quote' : 'text', runs }]
  })
}

function table(columns: string[], rows: string[][]): ReportTable {
  return {
    kind: 'table',
    columns,
    rows,
    numeric: columns.map(
      (_, column) =>
        rows.some((row) => row[column]) &&
        rows.every((row) => !row[column] || NUMBER.test(row[column])),
    ),
  }
}

/** Roughly how many characters fit across a page of table text. */
const LINE = 84

/** Columns share the page by how much they hold, and none splits a word. */
export function columnShares({ columns, rows }: ReportTable): number[] {
  const cells = columns.map((column, index) => [
    column,
    ...rows.map((row) => row[index] ?? ''),
  ])

  const wanted = cells.map((texts) =>
    Math.max(5, ...texts.map((text) => Math.min(text.length, 42))),
  )

  const least = cells.map((texts) =>
    Math.max(
      ...texts.flatMap((text) => text.split(/\s+/)).map((word) => word.length),
    ),
  )

  const sum = (values: readonly number[]) =>
    values.reduce((total, value) => total + value, 0)

  // Too much for one page whatever is done: share by content alone.
  const floors = least.map((length) => Math.min(length + 3, 24) / LINE)

  if (sum(floors) >= 1) return wanted.map((length) => length / sum(wanted))

  const spare = wanted.map((length, index) =>
    Math.max(length / sum(wanted) - (floors[index] ?? 0), 0),
  )

  if (sum(spare) === 0) return floors.map((floor) => floor / sum(floors))

  return floors.map(
    (floor, index) =>
      floor + ((1 - sum(floors)) * (spare[index] ?? 0)) / sum(spare),
  )
}

/** The best value and conclusion of each experiment, one row each. */
export function comparisonTable<Value>(value: Value): ReportTable {
  return {
    ...table(
      COMPARISON_COLUMNS.map((column) => column.label),
      reportComparison(value).map((row) => [
        `${row.identifier} ${row.title}`,
        row.measured,
        row.value,
        row.outcome ? CONCLUSION_VERDICT_LABELS[row.outcome] : '',
        row.conclusion,
      ]),
    ),
    numeric: COMPARISON_COLUMNS.map((column) => column.numeric === true),
  }
}

interface BlockEvidence {
  picture?: ReportPicture
  sheet?: unknown
  analysisResult?: unknown
  figure?: PdfFigure
}

type Payload = Record<string, z.infer<typeof z.json>>

/** The numbers recorded for an analysis, as a table and its notes. */
export function analysisParts<Value>(value: Value): ReportPart[] {
  return printableAnalyses(
    recordedAnalysisList.catch([]).parse([value]),
  ).flatMap((recorded): ReportPart[] => {
    if (recorded.status === 'failed')
      return [
        {
          kind: 'note',
          text: recorded.error ?? 'The analysis could not be worked out.',
        },
      ]

    const grouped = recorded.headlines.some((headline) => headline.group)

    const rows = recorded.headlines.flatMap((headline) =>
      headline.stats.map((stat) => [
        ...(grouped ? [headline.group ?? ''] : []),
        stat.label,
        stat.detail ? `${stat.value} (${stat.detail})` : stat.value,
      ]),
    )

    return [
      ...(rows.length > 0
        ? [table([...(grouped ? ['Group'] : []), 'Statistic', 'Value'], rows)]
        : []),
      ...recorded.limitNotes.map((text): ReportPart => ({
        kind: 'note',
        text,
      })),
    ]
  })
}

function stepParts(payload: Payload): ReportPart[] {
  const note = words.parse(payload.note)

  return [
    {
      kind: 'item',
      marker: `${words.parse(payload.stepNumber)}.`,
      depth: 0,
      runs: [{ text: words.parse(payload.text) }],
    },
    ...(note ? [{ kind: 'note' as const, text: note }] : []),
  ]
}

function materialsParts(payload: Payload): ReportPart[] {
  const items = z
    .array(
      z.object({
        identifier: words,
        title: words,
        quantity: z.json().optional(),
        unit: z
          .object({
            symbol: z.string().optional(),
            code: z.string().optional(),
          })
          .optional()
          .catch(undefined),
      }),
    )
    .catch([])
    .parse(payload.items)

  if (items.length === 0) return []

  return [
    table(
      ['ID', 'Name', 'Quantity'],
      items.map((item) => [
        item.identifier,
        item.title,
        `${formatFrozenCell(item.quantity)} ${item.unit?.symbol ?? item.unit?.code ?? ''}`.trim(),
      ]),
    ),
  ]
}

function tableParts(payload: Payload): ReportPart[] {
  const columns = z.array(words).catch([]).parse(payload.columns)

  const rows = z.array(z.array(z.json())).catch([]).parse(payload.rows)

  return columns.length > 0
    ? [
        table(
          columns,
          rows.map((row) => row.map((cell) => formatFrozenCell(cell))),
        ),
      ]
    : []
}

function sheetParts<Value>(value: Value): ReportPart[] {
  const evidence = sheetEvidenceFromEnvelope({ sheetEvidence: [value] })
    .values()
    .next().value

  const grid = evidence ? frozenSheetGridFromEvidence(evidence) : null

  return grid && grid.columns.length > 0
    ? [
        table(
          grid.columns.map((column) => column.label),
          grid.rows,
        ),
      ]
    : [{ kind: 'note', text: 'This sheet was not kept when it was submitted.' }]
}

function valueParts(payload: Payload): ReportPart[] {
  const number = z.number().safeParse(payload.value)

  const value = number.success
    ? formatNumber(number.data)
    : words.parse(payload.value)

  const provenance = words.parse(payload.provenance)

  return [
    {
      kind: 'text',
      runs: [
        { text: `${words.parse(payload.label)} ` },
        { text: `${value} ${words.parse(payload.unit)}`.trim(), bold: true },
        ...(provenance ? [{ text: ` (${provenance})` }] : []),
      ],
    },
  ]
}

function conclusionParts(payload: Payload): ReportPart[] {
  const about = [
    words.parse(payload.verdict)
      ? CONCLUSION_VERDICT_LABELS[conclusionVerdictOf(payload.verdict)]
      : '',
    words.parse(payload.basis),
  ].filter(Boolean)

  return [
    { kind: 'text', runs: [{ text: words.parse(payload.text) }] },
    ...(about.length > 0
      ? [{ kind: 'note' as const, text: about.join('. ') }]
      : []),
  ]
}

function checklistParts(payload: Payload): ReportPart[] {
  return z
    .array(z.object({ text: words, checked: z.boolean().catch(false) }))
    .catch([])
    .parse(payload.items)
    .map((item) => ({
      kind: 'item',
      marker: item.checked ? '[x]' : '[ ]',
      depth: 0,
      runs: [{ text: item.text }],
    }))
}

function chartParts(payload: Payload, evidence: BlockEvidence): ReportPart[] {
  const parts: ReportPart[] = [
    ...(evidence.figure
      ? [{ kind: 'figure' as const, figure: evidence.figure }]
      : []),
    ...(evidence.analysisResult ? analysisParts(evidence.analysisResult) : []),
  ]

  return parts.length > 0
    ? parts
    : [
        {
          kind: 'note',
          text: `The chart ${words.parse(payload.title)} is in the notebook.`.replace(
            / +/g,
            ' ',
          ),
        },
      ]
}

function calloutParts(payload: Payload): ReportPart[] {
  const text = words.parse(payload.text)

  return text ? [{ kind: 'quote', runs: [{ text }] }] : []
}

function linkedRecordParts(payload: Payload): ReportPart[] {
  const text = [
    words.parse(payload.targetIdentifier),
    words.parse(payload.label),
  ]
    .filter(Boolean)
    .join(' ')

  return text ? [{ kind: 'text', runs: [{ text }] }] : []
}

function fileParts(payload: Payload, evidence: BlockEvidence): ReportPart[] {
  const name = words.parse(payload.displayName) || words.parse(payload.fileName)
  const caption = words.parse(payload.caption)

  if (evidence.picture)
    return [
      { kind: 'picture', picture: evidence.picture, name: caption || name },
      ...(caption ? [{ kind: 'note' as const, text: caption }] : []),
    ]

  return name || caption
    ? [{ kind: 'note', text: [name, caption].filter(Boolean).join('. ') }]
    : []
}

/** What a block written in the report prints as: only what is on the page. */
export function writtenParts(
  block: { type: string; payload: Payload },
  evidence: BlockEvidence = {},
): ReportPart[] {
  switch (block.type) {
    case 'rich_text':
      return richTextParts(block.payload.doc, true)
    case 'conclusion':
      return [
        { kind: 'heading', runs: [{ text: 'Conclusion' }] },
        ...conclusionParts(block.payload),
      ]
    default:
      return blockParts(block, evidence)
  }
}

/** What one piece of evidence prints as, whichever file it goes into. */
export function blockParts(
  block: { type: string; payload: Payload },
  evidence: BlockEvidence = {},
): ReportPart[] {
  const { payload } = block

  switch (block.type) {
    case 'rich_text':
      return richTextParts(payload.doc)
    case 'procedure_step':
      return stepParts(payload)
    case 'materials':
      return materialsParts(payload)
    case 'metric':
      return valueParts(payload)
    case 'conclusion':
      return conclusionParts(payload)
    case 'sheet':
      return sheetParts(evidence.sheet)
    case 'table':
      return tableParts(payload)
    case 'checklist':
      return checklistParts(payload)
    case 'callout':
      return calloutParts(payload)
    case 'linked_record':
      return linkedRecordParts(payload)
    case 'file':
      return fileParts(payload, evidence)
    case 'chart':
    case 'analysis':
      return chartParts(payload, evidence)
    default: {
      const text = ['title', 'name', 'text', 'fileName']
        .map((key) => words.parse(payload[key]))
        .find(Boolean)

      return [
        {
          kind: 'note',
          text:
            text ?? `This ${block.type.replace(/_/g, ' ')} is in the notebook.`,
        },
      ]
    }
  }
}
