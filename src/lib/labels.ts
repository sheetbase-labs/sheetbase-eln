import { z } from 'zod'

export const LABEL_QR_PATH = '/r/'

export const PLUGIN_ITEM_RE = /^plugin\.[a-z0-9_-]{1,64}\.[a-z][a-z0-9-]{0,48}$/

export const labelTemplateSchema = z.strictObject({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  name: z.string().min(1).max(120),

  recordKind: z.string().min(1).max(48),
  showCondition: z.boolean(),
  showUseBy: z.boolean(),
  showLot: z.boolean().default(true),
  showSampleType: z.boolean().default(false),
  widthMm: z.number().int().min(10).max(200).default(50),
  heightMm: z.number().int().min(10).max(200).default(25),

  barcodeType: z
    .union([z.enum(['qr', 'code128']), z.string().regex(PLUGIN_ITEM_RE)])
    .default('qr'),

  layout: z
    .union([z.literal('standard'), z.string().regex(PLUGIN_ITEM_RE)])
    .default('standard'),
  isDefault: z.boolean().default(false),
  archivedAt: z.string().nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export type LabelTemplate = z.infer<typeof labelTemplateSchema>

export const labelTemplateRowSchema = z.record(z.string(), z.json())

export type LabelTemplateRow = z.output<typeof labelTemplateRowSchema>

export type BarcodeType = LabelTemplate['barcodeType']

export const BARCODE_TYPE_LABELS: Record<'qr' | 'code128', string> = {
  qr: 'QR code',
  code128: 'Barcode (Code 128)',
}

export function isPluginItem(value: string | null | undefined): boolean {
  return value != null && PLUGIN_ITEM_RE.test(value)
}

export const DEFAULT_LABEL_TEMPLATE: Pick<
  LabelTemplate,
  | 'showCondition'
  | 'showUseBy'
  | 'showLot'
  | 'showSampleType'
  | 'widthMm'
  | 'heightMm'
  | 'barcodeType'
  | 'layout'
> = {
  showCondition: true,
  showUseBy: true,
  showLot: true,
  showSampleType: false,
  widthMm: 50,
  heightMm: 25,
  barcodeType: 'qr',
  layout: 'standard',
}

export function labelTemplateFromRow(row: LabelTemplateRow): LabelTemplate {
  return parseLabelTemplate({
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    recordKind: row.record_kind,
    showCondition: row.show_condition,
    showUseBy: row.show_use_by,
    showLot: row.show_lot,
    showSampleType: row.show_sample_type,
    widthMm: row.width_mm,
    heightMm: row.height_mm,
    barcodeType: row.barcode_type,
    layout: row.layout ?? 'standard',
    isDefault: row.is_default,
    archivedAt: row.archived_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  })
}

export function parseLabelTemplate(value: LabelTemplateRow): LabelTemplate {
  return labelTemplateSchema.parse(value)
}

export function labelQrPayload(host: string, identifier: string): string {
  const trimmedHost = host.trim().replace(/\/+$/, '')

  if (!trimmedHost) throw new Error('A label needs a host to build its code.')

  const base = /^https?:\/\//i.test(trimmedHost)
    ? trimmedHost
    : `https://${trimmedHost}`

  return `${base}${LABEL_QR_PATH}${encodeURIComponent(identifier.trim())}`
}

export interface LabelSource {
  identifier: string
  lot?: string | null
  sampleType?: string | null
  condition?: string | null
  useBy?: string | null

  signalWord?: string | null
}

export interface LabelLine {
  kind: 'identifier' | 'type' | 'lot' | 'storage' | 'signal'
  text: string
}

export function buildLabelLines(
  source: LabelSource,
  show: Partial<
    Pick<
      LabelTemplate,
      'showLot' | 'showSampleType' | 'showCondition' | 'showUseBy'
    >
  > = {},
): LabelLine[] {
  const {
    showLot = true,
    showSampleType = false,
    showCondition = true,
    showUseBy = true,
  } = show

  const lines: LabelLine[] = [
    { kind: 'identifier', text: source.identifier.trim() },
  ]

  const sampleType = source.sampleType?.trim()

  if (showSampleType && sampleType) {
    lines.push({ kind: 'type', text: sampleType })
  }

  const lot = source.lot?.trim()

  if (showLot && lot) lines.push({ kind: 'lot', text: lot })
  const condition = showCondition ? source.condition?.trim() : undefined
  const useBy = showUseBy ? source.useBy?.trim() : undefined

  if (condition && useBy) {
    lines.push({ kind: 'storage', text: `${condition} · use by ${useBy}` })
  } else if (useBy) {
    lines.push({ kind: 'storage', text: `use by ${useBy}` })
  } else if (condition) {
    lines.push({ kind: 'storage', text: condition })
  }

  const signalWord = source.signalWord?.trim()

  if (signalWord) lines.push({ kind: 'signal', text: signalWord.toUpperCase() })

  return lines
}
