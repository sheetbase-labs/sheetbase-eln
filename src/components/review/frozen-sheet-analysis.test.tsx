import { render, screen } from '@testing-library/react'
import { z } from 'zod'
import { describe, expect, it } from 'vitest'

import { frozenFitDefinition, frozenFitEvidence } from './frozen-fit-fixture'
import { FrozenSheetAnalysis } from './frozen-sheet-analysis'

describe('the analysis of a frozen sheet', () => {
  it('shows the model, fitted values and their errors from the frozen rows', () => {
    render(
      <FrozenSheetAnalysis
        settings={frozenFitDefinition}
        evidence={frozenFitEvidence}
      />,
    )

    const region = screen.getByRole('region', {
      name: 'Analysis of the frozen sheet',
    })

    expect(region.textContent).toContain('Michaelis–Menten curve')
    expect(region.textContent).toContain('212.7')
    expect(region.textContent).toContain('6.947')
    expect(region.textContent).toContain('0.06412')
    expect(region.textContent).toContain('0.008281')
  })

  it('shows nothing when the sheet was not frozen', () => {
    const { container } = render(
      <FrozenSheetAnalysis settings={frozenFitDefinition} evidence={[]} />,
    )

    expect(container.childElementCount).toBe(0)
  })

  it('counts a result at a limit like the chart and says how many', () => {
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
        evidence={[{ ...sheet, instanceState: state }]}
      />,
    )

    const region = screen.getByRole('region', {
      name: 'Analysis of the frozen sheet',
    })

    expect(region.textContent).toContain(
      '1 of 12 Rate results is at a limit, counted at half the limit',
    )
  })
})
