import { describe, expect, it } from 'vitest'

import { columnShares, comparisonTable } from './report-parts'

describe('columnShares', () => {
  it('shares the whole page and leaves room for the longest word', () => {
    const shares = columnShares({
      kind: 'table',
      columns: ['Outcome', 'Conclusion'],
      rows: [['Inconclusive', 'A long sentence about the run. '.repeat(8)]],
      numeric: [false, false],
    })

    expect(shares.reduce((total, share) => total + share, 0)).toBeCloseTo(1)
    expect(shares[0]).toBeGreaterThan('Inconclusive'.length / 84)
    expect(shares[1]).toBeGreaterThan(shares[0] ?? 1)
  })

  it('still fits the page when no column can keep its words whole', () => {
    const columns = Array.from({ length: 12 }, (_, n) => `Measurement${n}`)

    const shares = columnShares({
      kind: 'table',
      columns,
      rows: [],
      numeric: [],
    })

    expect(shares.reduce((total, share) => total + share, 0)).toBeCloseTo(1)
  })
})

describe('comparisonTable', () => {
  it('gives each experiment a row with its value and outcome', () => {
    const table = comparisonTable({
      rows: [
        {
          recordId: 'e1',
          identifier: 'EXP-1',
          title: 'Loads',
          revisionVersion: 2,
          measured: 'Best flux',
          value: 39.1,
          unit: 'LMH',
          verdict: 'supported',
          conclusion: 'Use 300 L/m².',
        },
      ],
    })

    expect(table.columns).toHaveLength(5)
    expect(table.rows[0]?.join(' ')).toContain('EXP-1')
    expect(table.rows[0]?.join(' ')).toContain('39.1 LMH')
    expect(table.rows[0]?.join(' ')).toContain('Supported')
  })
})
