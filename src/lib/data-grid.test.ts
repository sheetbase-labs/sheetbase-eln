import { describe, expect, it } from 'vitest'

import { fixedWidths } from './data-grid'

describe('fixedWidths', () => {
  it('gives the name column what the others leave', () => {
    const widths = fixedWidths([
      { id: 'id', size: 100, fullSize: 90 },
      { id: 'name', size: 220, fullSize: 300, grow: true },
      { id: 'owner', size: 140 },
    ])

    expect(Object.fromEntries(widths)).toEqual({
      id: 100,
      name: '100%',
      owner: 140,
    })
  })

  it('shares spare width between cut columns once the name fits', () => {
    const widths = fixedWidths([
      { id: 'name', size: 220, fullSize: 300, grow: true },
      { id: 'details', size: 100, fullSize: 400 },
      { id: 'carrier', size: 200, fullSize: 300 },
    ])

    // 300 for the name, 100 and 200 for the others: 600 is spoken for.
    expect(widths.get('details')).toBe(
      'calc(100px + clamp(0px, (100cqw - 600px) * 0.7500, 300px))',
    )
    expect(widths.get('carrier')).toBe(
      'calc(200px + clamp(0px, (100cqw - 600px) * 0.2500, 100px))',
    )
  })
})
