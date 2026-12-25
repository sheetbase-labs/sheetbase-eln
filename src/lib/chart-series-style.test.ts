import { describe, expect, it } from 'vitest'

import { chartSeriesStyle } from './chart-series-style'

describe('chartSeriesStyle', () => {
  it('draws twelve series before one looks like another', () => {
    const looks = Array.from({ length: 12 }, (_, index) => {
      const { marker, colour } = chartSeriesStyle(index)

      return `${marker} ${colour}`
    })

    expect(new Set(looks).size).toBe(12)
  })
})
