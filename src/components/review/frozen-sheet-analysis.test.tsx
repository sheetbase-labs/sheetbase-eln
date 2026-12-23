import { render, screen } from '@testing-library/react'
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
})
