/**
 * What the reviewer checks found, as sentences about the place they concern.
 *
 * A check result lists, per rule, the sheet blocks and formulas that failed.
 * The reading room shows each one on its own block, in plain words, rather
 * than as a table of rules. Three rules are left: column types, formulas the
 * engine can run, and formula results that no longer match their inputs.
 */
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

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

function field(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)[name]
    : undefined
}

/** A formula id reads `<block id>:<calculation id>`. */
function splitFormulaId(id: string | null): {
  blockId: string | null
  calculation: string | null
} {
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
    for (const column of list(item.evidence.invalidColumns)) {
      const blockId = text(field(column, 'tableId'))
      const name =
        text(field(column, 'fieldName')) ?? text(field(column, 'columnId'))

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
    for (const formula of list(item.evidence.unsupportedFormulas)) {
      const { blockId, calculation } = splitFormulaId(
        text(field(formula, 'id')),
      )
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
    for (const formula of [
      ...list(item.evidence.staleFormulas),
      ...list(item.evidence.missingResults),
    ]) {
      const { blockId, calculation } = splitFormulaId(
        text(field(formula, 'id')),
      )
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

    for (const calculation of list(sheet?.composedGrid?.calculations)) {
      if (text(field(calculation, 'id')) === calculationId) {
        return text(field(calculation, 'label'))
      }
    }

    return null
  }
}
