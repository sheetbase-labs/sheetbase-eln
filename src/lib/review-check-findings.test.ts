import { describe, expect, it } from 'vitest'

import {
  calculationLabelResolver,
  checkFindings,
  latestCheckResult,
} from './review-check-findings'
import type { CheckItemResult, ReviewCheckResultWire } from './review-checks'

function item(
  key: string,
  evidence: CheckItemResult['evidence'],
  overrides: Partial<CheckItemResult> = {},
): CheckItemResult {
  return {
    key,
    category: 'integrity',
    severity: 'blocking',
    label: key,
    status: 'fail',
    evidence,
    ...overrides,
  }
}

function result(
  results: CheckItemResult[],
  overrides: Partial<ReviewCheckResultWire> = {},
): ReviewCheckResultWire {
  // SAFETY: a fixture; only the fields these tests read are meaningful.
  return {
    id: 'r1',
    workspace_id: 'w1',
    record_id: 'rec1',
    revision_id: 'rev1',
    check_definition_key: 'default-scientific-checks',
    check_definition_version: 2,
    revision_integrity_digest: 'digest-a',
    check_definition_digest: 'def',
    input_digest: 'in',
    overall_status: 'fail',
    pass_count: 0,
    blocking_failure_count: results.length,
    warning_failure_count: 0,
    info_failure_count: 0,
    results,
    run_by_user_id: 'u1',
    run_session_id: 's1',
    run_role: 'reviewer',
    run_at: '2026-11-28T10:00:00Z',
    ...overrides,
  } as ReviewCheckResultWire
}

describe('checkFindings', () => {
  it('says nothing when every check passed', () => {
    expect(
      checkFindings(
        result([item('formula-supported', {}, { status: 'pass' })]),
      ),
    ).toEqual([])
    expect(checkFindings(null)).toEqual([])
  })

  it('names the column and the sheet block for a column without a valid type', () => {
    const [finding] = checkFindings(
      result([
        item('schema-valid-columns', {
          invalidColumns: [
            { tableId: 'block-1', fieldName: 'Viability', columnId: 'c1' },
          ],
        }),
      ]),
    )

    expect(finding?.blockId).toBe('block-1')
    expect(finding?.text).toBe('The column Viability has no valid type.')
  })

  it('names a stale calculation through its label, and says it plainly without one', () => {
    const labelled = checkFindings(
      result([
        item('formula-no-stale-results', {
          staleFormulas: [{ id: 'block-2:calc-1' }],
          missingResults: [{ id: 'block-2:calc-2' }],
        }),
      ]),
      (blockId, calculationId) =>
        blockId === 'block-2' && calculationId === 'calc-1' ? 'Mean' : null,
    )

    expect(labelled.map((f) => f.blockId)).toEqual(['block-2', 'block-2'])
    expect(labelled[0]?.text).toContain('Mean is out of date')
    expect(labelled[1]?.text).toBe('A result here is out of date.')
  })

  it('shows only the rules a reviewer is shown and skips informational ones', () => {
    expect(
      checkFindings(
        result([
          item('completeness-title', {}),
          item('formula-supported', {}, { severity: 'informational' }),
        ]),
      ),
    ).toEqual([])
  })

  it('still says a failed rule once when it names no place', () => {
    const [finding] = checkFindings(
      result([item('formula-supported', { unsupportedFormulas: [] })]),
    )

    expect(finding?.blockId).toBeNull()
    expect(finding?.text).toBe('Failed: formula-supported.')
  })

  it('does not fall over on evidence of an unexpected shape', () => {
    expect(() =>
      checkFindings(
        result([item('schema-valid-columns', { invalidColumns: 'nope' })]),
      ),
    ).not.toThrow()
  })
})

describe('latestCheckResult', () => {
  it('picks the newest run for exactly this version of the record', () => {
    const older = result([], { id: 'old', run_at: '2026-11-28T09:00:00Z' })
    const newer = result([], { id: 'new', run_at: '2026-11-28T11:00:00Z' })

    const other = result([], {
      id: 'other',
      revision_integrity_digest: 'digest-b',
      run_at: '2026-11-28T12:00:00Z',
    })

    expect(latestCheckResult([older, newer, other], 'digest-a')?.id).toBe('new')
    expect(latestCheckResult([older], null)).toBeNull()
    expect(latestCheckResult(null, 'digest-a')).toBeNull()
  })
})

describe('calculationLabelResolver', () => {
  it('finds a calculation name in the frozen sheet', () => {
    const resolve = calculationLabelResolver([
      {
        blockId: 'block-2',
        composedGrid: { calculations: [{ id: 'calc-1', label: 'Mean' }] },
      },
    ])

    expect(resolve('block-2', 'calc-1')).toBe('Mean')
    expect(resolve('block-2', 'nope')).toBeNull()
    expect(resolve('block-9', 'calc-1')).toBeNull()
  })
})
