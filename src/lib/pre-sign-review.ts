import { z } from 'zod'

import { t } from '#/copy'

import type {
  CanonicalRevisionEnvelope,
  RevisionChangeArea,
  RevisionDiffResult,
} from './revision-diff'

export type PreSignWarningKind =
  'missing-unit' | 'out-of-spec' | 'empty-required'

export interface PreSignWarning {
  id: string
  kind: PreSignWarningKind

  where: string

  field: string

  count: number

  limit?: string
}

export interface PreSignChangeLine {
  area: RevisionChangeArea | 'first'
  count: number
}

export interface PreSignReview {
  changes: PreSignChangeLine[]
  warnings: PreSignWarning[]

  compared: boolean
}

const recordSchema = z.record(z.string(), z.unknown())

export type Rec = z.infer<typeof recordSchema>

function list<T>(value: readonly T[] | null | undefined): readonly T[] {
  return Array.isArray(value) ? value : []
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- A frozen revision stores these as JSON; this is where an object is decoded from it.
function asRec(value: unknown): Rec | null {
  return recordSchema.safeParse(value).data ?? null
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- A frozen cell is stored JSON; its blank and empty-list forms are tested here.
function isEmptyCell(value: unknown): boolean {
  if (value === null || value === undefined) return true

  return (
    z.string().trim().max(0).safeParse(value).success ||
    z.array(z.unknown()).max(0).safeParse(value).success
  )
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- A frozen cell is stored JSON; a number or numeric text is read from it here.
function asNumber(value: unknown): number | null {
  const stored = z.number().finite().safeParse(value).data

  if (stored !== undefined) return stored
  const text = z.string().trim().min(1).safeParse(value).data

  if (text === undefined) return null
  const parsed = Number(text)

  return Number.isFinite(parsed) ? parsed : null
}

function sheetLabel(
  envelope: CanonicalRevisionEnvelope,
  blockId: string,
  index: number,
): string {
  const block = list(envelope.blocks).find((item) => item.id === blockId)
  const title = sheetPayloadTitle(asRec(block?.payload) ?? undefined)

  return title ?? `Sheet ${index + 1}`
}

export function sheetPayloadTitle(
  payloadValue: Rec | undefined,
): string | undefined {
  const payload = asRec(payloadValue)
  const stored = payload?.title ?? payload?.name ?? payload?.label
  const title = z.string().safeParse(stored).data

  return title?.trim() ? title : undefined
}

function fieldLabel(field: Rec): string {
  const label = z.string().safeParse(field.label).data

  if (label?.trim()) return label
  const key = z.string().safeParse(field.key).data

  if (key?.trim()) return key

  return 'Column'
}

function sheetWarnings(envelope: CanonicalRevisionEnvelope): PreSignWarning[] {
  const warnings: PreSignWarning[] = []
  list(envelope.sheetEvidence).forEach((sheet, index) => {
    warnings.push(
      ...sheetStateWarnings(
        sheet.blockId,
        sheetLabel(envelope, sheet.blockId, index),
        sheet.instanceState,
      ),
    )
  })

  return warnings
}

export function sheetStateWarnings(
  blockId: string,
  where: string,
  instanceState: Rec,
): PreSignWarning[] {
  const warnings: PreSignWarning[] = []
  const state = instanceState

  const fields = Array.isArray(state.localFields)
    ? state.localFields.map(asRec).filter((f): f is Rec => f !== null)
    : []

  const values = asRec(state.localValues) ?? {}
  const rows = Object.values(values).map((row) => asRec(row) ?? {})

  if (rows.length === 0) return warnings

  for (const field of fields) {
    const fieldId = z.string().safeParse(field.fieldId).data

    if (fieldId === undefined) continue

    if (field.lifecycle === 'retired' || field.lifecycle === 'draft') continue
    const computed = asRec(field.computation)?.mode === 'computed'
    const name = fieldLabel(field)

    if (field.nullable === false && !computed) {
      const empty = rows.filter((row) => isEmptyCell(row[fieldId])).length

      if (empty > 0) {
        warnings.push({
          id: `empty:${blockId}:${fieldId}`,
          kind: 'empty-required',
          where,
          field: name,
          count: empty,
        })
      }
    }

    const validation = asRec(field.validation) ?? {}
    const min = asNumber(validation.min)
    const max = asNumber(validation.max)

    if (min !== null || max !== null) {
      const out = rows.filter((row) => {
        const n = asNumber(row[fieldId])

        return (
          n !== null && ((min !== null && n < min) || (max !== null && n > max))
        )
      }).length

      if (out > 0) {
        const storedUnit = asRec(field.quantity)?.storageUnit
        const unit = z.string().safeParse(storedUnit).data
        const suffix = unit === undefined ? '' : ` ${unit}`
        warnings.push({
          id: `spec:${blockId}:${fieldId}`,
          kind: 'out-of-spec',
          where,
          field: name,
          count: out,
          limit:
            min !== null && max !== null
              ? `${min}–${max}${suffix}`
              : min !== null
                ? `≥ ${min}${suffix}`
                : `≤ ${max}${suffix}`,
        })
      }
    }

    const numeric =
      field.logicalType === 'decimal' || field.logicalType === 'integer'

    if (
      numeric &&
      !computed &&
      !asRec(field.quantity) &&
      rows.some((row) => asNumber(row[fieldId]) !== null)
    ) {
      warnings.push({
        id: `unit:${blockId}:${fieldId}`,
        kind: 'missing-unit',
        where,
        field: name,
        count: rows.filter((row) => asNumber(row[fieldId]) !== null).length,
      })
    }
  }

  return warnings
}

function tableWarnings(envelope: CanonicalRevisionEnvelope): PreSignWarning[] {
  const warnings: PreSignWarning[] = []

  for (const table of list(envelope.scientificTables)) {
    const columns = Array.isArray(table.columns)
      ? table.columns.map(asRec).filter((c): c is Rec => c !== null)
      : []

    const rows = Array.isArray(table.rows)
      ? table.rows.map(asRec).filter((r): r is Rec => r !== null)
      : []

    const displayName = z.string().safeParse(table.display_name).data
    const where = displayName?.trim() ? displayName : 'Table'

    for (const column of columns) {
      const apiName = z.string().safeParse(column.api_name).data

      if (apiName === undefined) continue
      const unit = z.string().safeParse(column.unit).data

      if (unit?.trim()) continue

      const numbers = rows.filter(
        (row) => asNumber(row[apiName]) !== null,
      ).length

      const filled = rows.filter((row) => !isEmptyCell(row[apiName])).length

      if (numbers > 0 && numbers === filled) {
        warnings.push({
          id: `unit:${String(table.id)}:${String(column.id)}`,
          kind: 'missing-unit',
          where,
          field: z.string().safeParse(column.display_name).data || apiName,
          count: numbers,
        })
      }
    }
  }

  return warnings
}

const KIND_ORDER: Record<PreSignWarningKind, number> = {
  'out-of-spec': 0,
  'empty-required': 1,
  'missing-unit': 2,
}

export function buildPreSignReview(
  revision: CanonicalRevisionEnvelope,
  diff: RevisionDiffResult | null,
): PreSignReview {
  const warnings = [
    ...sheetWarnings(revision),
    ...tableWarnings(revision),
  ].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind])

  const changes: PreSignChangeLine[] = []

  if (diff) {
    const byArea = new Map<RevisionChangeArea, number>()

    for (const change of diff.changes) {
      byArea.set(change.area, (byArea.get(change.area) ?? 0) + 1)
    }

    for (const [area, count] of byArea) changes.push({ area, count })
    changes.sort((a, b) => a.area.localeCompare(b.area))
  } else {
    const parts: Array<[RevisionChangeArea, number]> = [
      ['blocks', list(revision.blocks).length],
      [
        'tables',
        list(revision.scientificTables).length +
          list(revision.sheetEvidence).length,
      ],
      ['files', list(revision.files).length],
      ['links', list(revision.links).length],
    ]

    for (const [area, count] of parts) {
      if (count > 0) changes.push({ area, count })
    }
  }

  return { changes, warnings, compared: diff !== null }
}

export function preSignFacts(
  review: PreSignReview,
  diff: RevisionDiffResult | null,
): string {
  const lines: string[] = []

  if (review.compared && diff) {
    lines.push(
      `Changes since the earlier version: ${diff.counts.added} added, ${diff.counts.removed} removed, ${diff.counts.modified} edited, ${diff.counts.moved} moved.`,
    )

    for (const change of diff.changes.slice(0, 40)) {
      lines.push(`- ${change.kind} ${change.area}: ${change.label}`)
    }
  } else {
    lines.push('This is the first submitted version.')

    for (const line of review.changes)
      lines.push(`- ${line.count} ${line.area}`)
  }

  for (const warning of review.warnings) {
    lines.push(
      `Check (${warning.kind}): ${warning.where} / ${warning.field}, ${warning.count} value(s)${warning.limit ? `, limit ${warning.limit}` : ''}.`,
    )
  }

  return lines.join('\n')
}

export function preSignWarningText(warning: PreSignWarning): string {
  const values = {
    count: warning.count,
    field: warning.field,
    where: warning.where,
    limit: warning.limit ?? '',
  }

  return warning.kind === 'missing-unit'
    ? t('projects.preSign.warning.missingUnit', values)
    : warning.kind === 'out-of-spec'
      ? t('projects.preSign.warning.outOfSpec', values)
      : t('projects.preSign.warning.emptyRequired', values)
}
