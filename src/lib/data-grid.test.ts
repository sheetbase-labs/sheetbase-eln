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
      { id: 'updated', size: 100 },
    ])

    // 300 for the name, 100, 200 and 100 for the others: 700 is spoken for.
    expect(widths.get('details')).toBe(
      'calc(100px + clamp(0px, (100cqw - 700px) * 0.7500, 300px))',
    )
    expect(widths.get('carrier')).toBe(
      'calc(200px + clamp(0px, (100cqw - 700px) * 0.2500, 100px))',
    )
  })

  it('gives the last column in view room for the edge, only if it needs it', () => {
    const status = { id: 'status', size: 130, fullSize: 126 }
    const name = { id: 'name', size: 220, grow: true }

    expect(fixedWidths([name, status]).get('status')).toBe(140)
    expect(fixedWidths([status, name]).get('status')).toBe(130)
    expect(fixedWidths([name, { ...status, fullSize: 90 }]).get('status')).toBe(
      130,
    )
  })
})
