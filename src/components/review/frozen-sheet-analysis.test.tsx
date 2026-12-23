import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import {
  frozenFitDefinition,
  frozenFitEvidence,
  recordedFit,
} from './frozen-fit-fixture'
import { FrozenSheetAnalysis } from './frozen-sheet-analysis'

function region() {
  return screen.getByRole('region', { name: 'Analysis of the frozen sheet' })
}

describe('the recorded analysis of a frozen sheet', () => {
  it('shows the model, fitted values and errors the server recorded', () => {
    render(
      <FrozenSheetAnalysis
        settings={frozenFitDefinition}
        evidence={frozenFitEvidence}
        recorded={recordedFit()}
      />,
    )

    const text = region().textContent ?? ''

    expect(text).toContain('Michaelis–Menten curve')
    expect(text).toContain('212.7')
    expect(text).toContain('6.947')
    expect(text).toContain('0.06412')
    expect(text).toContain('0.008281')
    expect(text).toContain('Numbers recorded at submission')
  })

  it('keeps the recorded numbers when the code would now give others', () => {
    // The sheet still computes Vmax 212.7. What was recorded at signing said
    // 111; that is what the review must show, whatever the code does today.
    const recorded = recordedFit()

    const result = z
      .record(z.string(), z.json())
      .parse(structuredClone(recorded.result))

    const text = JSON.stringify(result).replaceAll('212.68', '111.11')

    render(
      <FrozenSheetAnalysis
        settings={frozenFitDefinition}
        evidence={frozenFitEvidence}
        recorded={{ ...recorded, result: JSON.parse(text) }}
      />,
    )

    expect(region().textContent).toContain('111.1')
    expect(region().textContent).not.toContain('212.7')
  })

  it('says when the numbers were added after submission', () => {
    render(
      <FrozenSheetAnalysis
        settings={frozenFitDefinition}
        evidence={frozenFitEvidence}
        recorded={recordedFit({ added_after_submission: true })}
      />,
    )

    expect(region().textContent).toContain('Numbers added after submission')
    expect(region().textContent).toContain('The signed record is unchanged')
  })

  it('shows the limit note recorded with the numbers', () => {
    const [sheet] = frozenFitEvidence
    const state = structuredClone(sheet.instanceState)

    const values = z
      .record(z.string(), z.record(z.string(), z.json()))
      .parse(state['localValues'])

    const [firstRow] = Object.keys(values)

    const rateField = Object.keys(values[firstRow]).at(1) ?? ''

    values[firstRow][rateField] = '<50'
    state['localValues'] = values

    render(
      <FrozenSheetAnalysis
        settings={frozenFitDefinition}
        evidence={frozenFitEvidence}
        recorded={recordedFit({}, [{ ...sheet, instanceState: state }])}
      />,
    )

    expect(region().textContent).toContain(
      '1 of 12 Rate results is at a limit, counted at half the limit',
    )
  })

  it('says plainly when the fit could not be worked out', () => {
    render(
      <FrozenSheetAnalysis
        settings={frozenFitDefinition}
        evidence={frozenFitEvidence}
        recorded={recordedFit({
          status: 'failed',
          result: null,
          error: 'The frozen sheet is not available for this fit.',
        })}
      />,
    )

    expect(screen.getByRole('alert').textContent).toContain('not available')
  })

  it('waits for the numbers, and says if they could not be recorded', () => {
    const { rerender } = render(
      <FrozenSheetAnalysis
        settings={frozenFitDefinition}
        evidence={frozenFitEvidence}
        recorded={undefined}
      />,
    )

    expect(region().textContent).toContain('Recording the analysis numbers')

    rerender(
      <FrozenSheetAnalysis
        settings={frozenFitDefinition}
        evidence={frozenFitEvidence}
        recorded={undefined}
        recordingFailed
      />,
    )

    expect(screen.getByRole('alert').textContent).toContain(
      'couldn’t be recorded',
    )
  })
})
