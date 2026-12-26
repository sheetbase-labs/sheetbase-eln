import { z } from 'zod'
import { t } from '#/copy'

import { conclusionVerdictOf } from '#/lib/conclusion-block'
import type { ConclusionVerdict } from '#/lib/conclusion-block'
import { formatNumber } from '#/lib/format-numbers'

const words = z.string().trim().catch('')

const comparisonSchema = z
  .object({
    rows: z.array(
      z.object({
        recordId: words,
        identifier: words,
        title: words,
        revisionVersion: z.number().catch(1),
        measured: words,
        value: z
          .union([z.number().transform(formatNumber), z.string()])
          .catch(''),
        unit: words,
        verdict: words,
        conclusion: words,
      }),
    ),
  })
  .catch({ rows: [] })

export interface ReportComparisonRow {
  recordId: string
  identifier: string
  title: string
  revisionVersion: number
  measured: string
  value: string
  outcome: ConclusionVerdict | null
  conclusion: string
}

/** The rows of a comparison section, as they were when it was made. */
export function reportComparison<Value>(value: Value): ReportComparisonRow[] {
  return comparisonSchema.parse(value).rows.map((row) => ({
    recordId: row.recordId,
    identifier: row.identifier,
    title: row.title,
    revisionVersion: row.revisionVersion,
    measured: row.measured,
    value: row.value ? `${row.value} ${row.unit}`.trim() : '',
    outcome: row.verdict ? conclusionVerdictOf(row.verdict) : null,
    conclusion: row.conclusion,
  }))
}

/** The comparison's columns, the same on the page and in every download. */
export const COMPARISON_COLUMNS: readonly {
  label: string
  numeric?: boolean
}[] = [
  { label: t('projects.reports.compare.experiment') },
  { label: t('projects.reports.compare.measured') },
  { label: t('projects.reports.compare.result'), numeric: true },
  { label: t('projects.reports.compare.outcome') },
  { label: t('projects.reports.compare.conclusion') },
]
