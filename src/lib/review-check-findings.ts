/**
 * What the reviewer checks found, as sentences about the place they concern.
 *
 * A check result lists, per rule, the sheet blocks and formulas that failed.
 * The reading room shows each one on its own block, in plain words, rather
 * than as a table of rules. Three rules are left: column types, formulas the
 * engine can run, and formula results that no longer match their inputs.
 */
import { z } from 'zod'

import { t } from '#/copy'

import type { CheckItemResult, ReviewCheckResultWire } from './review-checks'

export interface CheckFinding {
  /** Stable across renders: rule key plus the thing that failed. */
  id: string
  /** The rule that found it. */
  key: string
  /** The sheet block it concerns; null when the check names no place. */
  blockId: string | null
  /** What is wrong, in words for the person reviewing. */
  text: string
}

/** The rules a reviewer is shown; results from older definitions carry others. */
export const SHOWN_CHECK_KEYS: ReadonlySet<string> = new Set([
  'schema-valid-columns',
  'formula-supported',
  'formula-no-stale-results',
])

const nameSchema = z.string().min(1)

const columnsEvidence = z.object({
  invalidColumns: z
    .array(
      z.object({
        tableId: nameSchema.nullish().catch(null),
        fieldName: nameSchema.nullish().catch(null),
        columnId: nameSchema.nullish().catch(null),
      }),
    )
    .catch([]),
})

const formulaId = z.object({ id: nameSchema.nullish().catch(null) })

const formulasEvidence = z.object({
  unsupportedFormulas: z.array(formulaId).catch([]),
  staleFormulas: z.array(formulaId).catch([]),
  missingResults: z.array(formulaId).catch([]),
})

const calculationsSchema = z
  .array(
    z.object({
      id: nameSchema.nullish().catch(null),
      label: nameSchema.nullish().catch(null),
    }),
  )
  .catch([])

interface FormulaPlace {
  blockId: string | null
  calculation: string | null
}

/** A formula id reads `<block id>:<calculation id>`. */
function splitFormulaId(id: string | null | undefined): FormulaPlace {
  if (!id) return { blockId: null, calculation: null }
  const at = id.indexOf(':')

  return at < 0
    ? { blockId: id, calculation: null }
    : { blockId: id.slice(0, at), calculation: id.slice(at + 1) }
}

function findingsFor(
  item: CheckItemResult,
  calculationLabel: (blockId: string, calculationId: string) => string | null,
): CheckFinding[] {
  const found: CheckFinding[] = []

  if (item.key === 'schema-valid-columns') {
    for (const column of columnsEvidence.parse(item.evidence).invalidColumns) {
      const blockId = column.tableId ?? null
      const name = column.fieldName ?? column.columnId ?? null

      found.push({
        id: `${item.key}:${blockId ?? ''}:${name ?? ''}`,
        key: item.key,
        blockId,
        text: name
          ? t('projects.reviewRoom.finding.columnType', { name })
          : t('projects.reviewRoom.finding.columnTypeUnnamed'),
      })
    }
  }

  if (item.key === 'formula-supported') {
    for (const formula of formulasEvidence.parse(item.evidence)
      .unsupportedFormulas) {
      const { blockId, calculation } = splitFormulaId(formula.id)

      const label =
        blockId && calculation ? calculationLabel(blockId, calculation) : null

      found.push({
        id: `${item.key}:${blockId ?? ''}:${calculation ?? ''}`,
        key: item.key,
        blockId,
        text: label
          ? t('projects.reviewRoom.finding.formulaUnsupported', { name: label })
          : t('projects.reviewRoom.finding.formulaUnsupportedUnnamed'),
      })
    }
  }

  if (item.key === 'formula-no-stale-results') {
    const evidence = formulasEvidence.parse(item.evidence)

    for (const formula of [
      ...evidence.staleFormulas,
      ...evidence.missingResults,
    ]) {
      const { blockId, calculation } = splitFormulaId(formula.id)

      const label =
        blockId && calculation ? calculationLabel(blockId, calculation) : null

      found.push({
        id: `${item.key}:${blockId ?? ''}:${calculation ?? ''}`,
        key: item.key,
        blockId,
        text: label
          ? t('projects.reviewRoom.finding.resultStale', { name: label })
          : t('projects.reviewRoom.finding.resultStaleUnnamed'),
      })
    }
  }

  // A failed rule that named nothing still has to be said once.
  if (found.length === 0) {
    found.push({
      id: item.key,
      key: item.key,
      blockId: null,
      text: t('projects.reviewRoom.finding.generic', { label: item.label }),
    })
  }

  return found
}

/** The most recent result for exactly this version of the record. */
export function latestCheckResult(
  results: readonly ReviewCheckResultWire[] | null,
  integrityDigest: string | null,
): ReviewCheckResultWire | null {
  if (results === null || integrityDigest === null) return null

  return (
    [...results]
      .filter((result) => result.revision_integrity_digest === integrityDigest)
      .sort((a, b) => Date.parse(b.run_at) - Date.parse(a.run_at))
      .at(0) ?? null
  )
}

/** Every failed rule that matters, as sentences tied to a block. */
export function checkFindings(
  result: ReviewCheckResultWire | null,
  calculationLabel: (
    blockId: string,
    calculationId: string,
  ) => string | null = () => null,
): CheckFinding[] {
  if (!result) return []

  return result.results
    .filter((item) => item.status === 'fail' && SHOWN_CHECK_KEYS.has(item.key))
    .filter((item) => item.severity !== 'informational')
    .flatMap((item) => findingsFor(item, calculationLabel))
}

/** Looks a calculation's name up in the sheets the revision froze. */
export function calculationLabelResolver(
  evidence:
    | ReadonlyArray<{
        blockId: string
        composedGrid?: { calculations?: unknown } | null
      }>
    | undefined,
): (blockId: string, calculationId: string) => string | null {
  return (blockId, calculationId) => {
    const sheet = evidence?.find((item) => item.blockId === blockId)

    for (const calculation of calculationsSchema.parse(
      sheet?.composedGrid?.calculations,
    )) {
      if (calculation.id === calculationId) return calculation.label ?? null
    }

    return null
  }
}
