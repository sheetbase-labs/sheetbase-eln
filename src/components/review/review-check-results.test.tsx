import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import type {
  CheckItemResult,
  ReviewCheckResultWire,
} from '#/lib/review-checks'
import { ReviewCheckResults } from './review-check-results'

afterEach(cleanup)

function result(evidence: CheckItemResult['evidence']): ReviewCheckResultWire {
  return {
    id: 'result-1',
    workspace_id: 'workspace-1',
    record_id: 'record-1',
    revision_id: 'revision-1',
    check_definition_key: 'submission',
    check_definition_version: 3,
    revision_integrity_digest: 'a'.repeat(64),
    check_definition_digest: 'b'.repeat(64),
    input_digest: 'c'.repeat(64),
    overall_status: 'fail',
    pass_count: 0,
    blocking_failure_count: 1,
    warning_failure_count: 0,
    info_failure_count: 0,
    results: [
      {
        key: 'quantity',
        category: 'schema',
        severity: 'blocking',
        label: 'Scientific quantity evidence',
        status: 'fail',
        evidence,
      },
    ],
    run_by_user_id: 'reviewer-1',
    run_session_id: 'review-session',
    run_role: 'reviewer',
    run_at: '2026-11-09T12:00:00Z',
    idempotency_key: 'run-1',
    created_at: '2026-11-09T12:00:00Z',
  }
}

function expand(evidence: CheckItemResult['evidence']) {
  render(<ReviewCheckResults result={result(evidence)} />)
  fireEvent.click(
    screen.getByRole('button', { name: /Scientific quantity evidence/ }),
  )
}

describe('immutable review evidence', () => {
  it('expands JSON evidence', () => {
    expand({ titre: '9.5000E+05', unit: 'TU/mL' })
    expect(screen.getByText(/9.5000E\+05/)).toBeTruthy()
    expect(screen.getByText(/TU\/mL/)).toBeTruthy()
    expect(
      screen.getByRole('button', { name: /Scientific quantity evidence/ }),
    ).toHaveProperty('ariaExpanded', 'true')
  })

  it('renders nested and array evidence', () => {
    expand({ samples: [{ id: 'a', value: 17 }], note: null })
    expect(screen.getByText(/samples/)).toBeTruthy()
    expect(screen.getByText(/17/)).toBeTruthy()
  })

  it('renders scalar evidence without coercion', () => {
    expand({ count: 17, passed: true, note: null })

    const code = screen.getByRole('group', {
      name: /Evidence for Scientific quantity evidence/,
    })

    expect(code.textContent).toContain('count')
    expect(code.textContent).toContain('passed')
    expect(code.textContent).toContain('true')
  })
})
