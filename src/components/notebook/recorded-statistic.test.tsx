import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import {
  ANALYSIS_DEFINITION_VERSION,
  runAnalysis,
} from '#/lib/analysis-definition'
import type { AnalysisDefinition } from '#/lib/analysis-definition'
import type { RecordedAnalysis } from '#/lib/analysis-results-record'
import { RecordedStatistic } from './recorded-statistic'

const statistic: AnalysisDefinition = {
  definitionVersion: ANALYSIS_DEFINITION_VERSION,
  kind: 'descriptive',
  datasets: [{ datasetId: 'd' }],
  value: { fieldId: 'y' },
  group: { fieldId: 'g' },
}

const columns = [
  { id: 'y', label: 'Signal', logicalType: 'decimal' },
  { id: 'g', label: 'Condition', logicalType: 'text' },
]

// Rows whose mean is 6, while the stored numbers below say 111.
const rows = [
  { y: 5, g: 'b' },
  { y: 7, g: 'b' },
]

// What the server stored at submission: the same statistic over other values.
function storedResult() {
  const run = runAnalysis(
    statistic,
    [
      { id: 'y', label: 'Signal', logicalType: 'decimal' },
      { id: 'g', label: 'Condition', logicalType: 'text' },
    ],
    [
      { y: 111, g: 'b' },
      { y: 111, g: 'b' },
    ],
  )

  if (!run.ok) throw new Error('the stored statistic did not run')

  return run.result
}

function recorded(overrides: Partial<RecordedAnalysis>): RecordedAnalysis {
  return {
    block_id: 'b',
    status: 'computed',
    result: storedResult(),
    limits: [],
    engine_version: 'method 1, curve fit 1',
    error: null,
    added_after_submission: false,
    created_at: '2026-12-23T00:00:00Z',
    ...overrides,
  }
}

describe('RecordedStatistic', () => {
  it('shows the stored numbers, not what the code would give today', () => {
    render(
      <RecordedStatistic
        statistic={statistic}
        rows={rows}
        columns={columns}
        recorded={recorded({})}
        recordingFailed={false}
      />,
    )

    expect(document.body.textContent).toContain('111')
    expect(document.body.textContent).not.toMatch(/\b6\b.*mean|mean.*\b6\b/)
    expect(screen.getByText(/recorded at submission/i)).toBeTruthy()
  })

  it('says when the numbers were added after submission', () => {
    render(
      <RecordedStatistic
        statistic={statistic}
        rows={rows}
        columns={columns}
        recorded={recorded({ added_after_submission: true })}
        recordingFailed={false}
      />,
    )

    expect(screen.getByText(/added after submission/i)).toBeTruthy()
  })

  it('says plainly when the numbers could not be worked out', () => {
    render(
      <RecordedStatistic
        statistic={statistic}
        rows={rows}
        columns={columns}
        recorded={recorded({
          status: 'failed',
          result: null,
          error: 'The pinned dataset version could not be read.',
        })}
        recordingFailed={false}
      />,
    )

    expect(screen.getByRole('alert').textContent).toContain('could not be read')
  })

  it('waits for the numbers, and says if they could not be recorded', () => {
    const { rerender } = render(
      <RecordedStatistic
        statistic={statistic}
        rows={rows}
        columns={columns}
        recorded={undefined}
        recordingFailed={false}
      />,
    )

    expect(screen.getByText(/recording/i)).toBeTruthy()

    rerender(
      <RecordedStatistic
        statistic={statistic}
        rows={rows}
        columns={columns}
        recorded={undefined}
        recordingFailed
      />,
    )

    expect(screen.getByRole('alert')).toBeTruthy()
  })
})
