import { describe, expect, it } from 'vitest'

import { looksLikeHeaderRow } from './sheet-paste-header'

describe('looksLikeHeaderRow', () => {
  it('reads a row of names above numbers as column names', () => {
    expect(
      looksLikeHeaderRow([
        ['Sample', 'Titre', 'Viability %'],
        ['A', '1.2', '95'],
      ]),
    ).toBe(true)
  })

  it('leaves a numeric first row as data', () => {
    expect(
      looksLikeHeaderRow([
        ['1', '2'],
        ['3', '4'],
      ]),
    ).toBe(false)
  })

  it('leaves a block of only words as data', () => {
    expect(
      looksLikeHeaderRow([
        ['Buffer', 'Lot'],
        ['PBS', 'x'],
      ]),
    ).toBe(false)
  })

  it('needs a gap-free first row and a second row', () => {
    expect(looksLikeHeaderRow([['Sample', '', 'Titre']])).toBe(false)
    expect(
      looksLikeHeaderRow([
        ['Sample', '', 'Titre'],
        ['A', '1', '2'],
      ]),
    ).toBe(false)
  })

  it('refuses repeated names', () => {
    expect(
      looksLikeHeaderRow([
        ['Run', 'run'],
        ['1', '2'],
      ]),
    ).toBe(false)
  })
})
