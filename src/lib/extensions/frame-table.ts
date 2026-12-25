import { z } from 'zod'

import type { ExtensionValue } from './points'
import { sanitizeSvg } from './screens'

export interface FrameTableCell {
  text?: string
  svg?: string
  image?: string
  href?: string
  shade?: number
  sort?: number | string | null
  status?: { label: string; tone: FrameStatusTone }
  link?: { kind: string; id: string; label?: string; mono?: boolean }
}

/** The dots a plugin cell can show: the same ones the app's Status draws. */
export const FRAME_STATUS_TONES = [
  'draft',
  'progress',
  'review',
  'warn',
  'ok',
  'bad',
  'stored',
  'none',
  'analysis',
  'lab',
] as const

export type FrameStatusTone = (typeof FRAME_STATUS_TONES)[number]

/** Names plugins used before the status ladder; they still draw, as the dot that replaced them. */
const OLD_TONES = { unplaced: 'warn' } as const satisfies Record<
  string,
  FrameStatusTone
>

const toneInput = z
  .enum([...FRAME_STATUS_TONES, ...Object.keys(OLD_TONES)] as [
    string,
    ...string[],
  ])
  .transform((tone): FrameStatusTone => {
    if (tone in OLD_TONES) return OLD_TONES[tone as keyof typeof OLD_TONES]

    return FRAME_STATUS_TONES.find((t) => t === tone) ?? 'none'
  })

export interface FrameTable {
  columns: { key: string; label: string; align?: 'right' }[]
  rows: { id: string; cells: Record<string, FrameTableCell> }[]
  sort?: { key: string; descending: boolean }
  empty?: string
}

export const FRAME_TABLE_LIMITS = { columns: 40, rows: 5000, text: 500 }

const IMAGE_RE = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/
const INTERNAL_PATH_RE = /^\/(?!\/)[A-Za-z0-9._~!$&'()*+,;=:@%/?#-]*$/

const cellInput = z
  .object({
    text: z.string().optional().catch(undefined),
    svg: z.string().optional().catch(undefined),
    image: z.string().regex(IMAGE_RE).optional().catch(undefined),
    href: z
      .string()
      .max(500)
      .regex(INTERNAL_PATH_RE)
      .optional()
      .catch(undefined),
    shade: z.number().optional().catch(undefined),
    status: z
      .object({
        label: z.string().transform((v) => v.slice(0, 80)),
        tone: toneInput.catch('none'),
      })
      .optional()
      .catch(undefined),
    link: z
      .object({
        kind: z.string().max(40),
        id: z.string().max(200),
        label: z
          .string()
          .optional()
          .transform((v) => v?.slice(0, 200)),
        mono: z.boolean().optional().catch(undefined),
      })
      .optional()
      .catch(undefined),
    sort: z
      .union([
        z.string().transform((value) => value.slice(0, 200)),
        z.number(),
        z.null(),
      ])
      .optional()
      .catch(undefined),
  })
  .catch({})

const columnInput = z.object({
  key: z.string(),
  label: z.string(),
  align: z.literal('right').optional().catch(undefined),
})

const rowInput = z.object({
  id: z.string(),
  cells: z.record(z.string(), z.unknown()),
})

const tableInput = z.object({
  columns: z.array(z.unknown()),
  rows: z.array(z.unknown()),
  sort: z
    .object({
      key: z.string(),
      descending: z.boolean().catch(false),
    })
    .optional()
    .catch(undefined),
  empty: z.string().optional().catch(undefined),
})

function checkCell(raw: z.infer<typeof cellInput>): FrameTableCell {
  const cell: FrameTableCell = {}

  if (raw.text !== undefined)
    cell.text = raw.text.slice(0, FRAME_TABLE_LIMITS.text)

  if (raw.svg !== undefined) {
    const clean = sanitizeSvg(raw.svg)

    if (clean) cell.svg = clean
  }

  if (raw.image !== undefined) cell.image = raw.image

  if (raw.href !== undefined) cell.href = raw.href

  if (raw.shade !== undefined) cell.shade = Math.min(1, Math.max(0, raw.shade))

  if (raw.status !== undefined) cell.status = raw.status

  if (raw.link !== undefined) cell.link = raw.link

  if (raw.sort !== undefined) cell.sort = raw.sort

  return cell
}

export function checkFrameTable(raw: ExtensionValue): FrameTable | null {
  const parsed = tableInput.safeParse(raw)

  if (!parsed.success) return null

  const input = parsed.data
  const columns: FrameTable['columns'] = []

  for (const candidate of input.columns.slice(0, FRAME_TABLE_LIMITS.columns)) {
    const column = columnInput.safeParse(candidate)

    if (!column.success) continue
    const c = column.data

    const out: FrameTable['columns'][number] = {
      key: c.key.slice(0, 80),
      label: c.label.slice(0, 80),
    }

    if (c.align) out.align = c.align
    columns.push(out)
  }

  if (columns.length === 0) return null
  const rows: FrameTable['rows'] = []

  for (const candidate of input.rows.slice(0, FRAME_TABLE_LIMITS.rows)) {
    const row = rowInput.safeParse(candidate)

    if (!row.success) continue
    const r = row.data
    const cells: Record<string, FrameTableCell> = {}

    for (const column of columns)
      cells[column.key] = checkCell(cellInput.parse(r.cells[column.key]))
    rows.push({ id: r.id.slice(0, 80), cells })
  }

  const table: FrameTable = { columns, rows }

  if (input.sort) table.sort = input.sort

  if (input.empty !== undefined) table.empty = input.empty.slice(0, 200)

  return table
}

const sortValue = (cell: FrameTableCell): number | string | null => {
  if (cell.sort !== undefined) return cell.sort

  return cell.text === undefined || cell.text === '' ? null : cell.text
}

export function sortFrameRows(
  rows: FrameTable['rows'],
  sort: { key: string; descending: boolean } | null,
): FrameTable['rows'] {
  if (!sort) return rows

  return [...rows].sort((a, b) => {
    const x = sortValue(a.cells[sort.key] ?? {})
    const y = sortValue(b.cells[sort.key] ?? {})

    if (x === y) return 0

    if (x === null) return 1

    if (y === null) return -1

    const numericX = z.number().safeParse(x)
    const numericY = z.number().safeParse(y)

    const order =
      numericX.success && numericY.success
        ? numericX.data - numericY.data
        : String(x).localeCompare(String(y), undefined, { numeric: true })

    return sort.descending ? -order : order
  })
}
