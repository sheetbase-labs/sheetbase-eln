import { describe, expect, it } from 'vitest'

import {
  censoredSubstitute,
  limitNoteText,
  numbersWithLimits,
  parseCensored,
  splitForColumns,
} from './censored-value'

describe('parseCensored', () => {
  it('reads a sign with a number and keeps the number as typed', () => {
    expect(parseCensored('<0.50')).toEqual({
      sign: '<',
      limit: 0.5,
      label: null,
      text: '<0.50',
    })
    expect(parseCensored(' < 12 ')?.text).toBe('<12')
    expect(parseCensored('≤0.1')?.text).toBe('<0.1')
    expect(parseCensored('>1e3')?.limit).toBe(1000)
  })

  it('reads a sign with a label', () => {
    expect(parseCensored('<LOD')).toMatchObject({ limit: null, label: 'LOD' })
    expect(parseCensored('>ULOQ')?.sign).toBe('>')
  })

  it('leaves everything else alone', () => {
    for (const text of ['0.5', 'LOD', '<', '< two words', 'a<1', '', '<-1'])
      expect(parseCensored(text)).toBeNull()
    expect(parseCensored(3)).toBeNull()
  })
})

describe('policies', () => {
  const below = parseCensored('<0.5')!
  const above = parseCensored('>100')!

  it('counts below at half and above at the limit', () => {
    expect(censoredSubstitute(below)).toBe(0.25)
    expect(censoredSubstitute(above)).toBe(100)
    expect(censoredSubstitute(below, 'limit')).toBe(0.5)
    expect(censoredSubstitute(below, 'exclude')).toBeNull()
    expect(censoredSubstitute(parseCensored('<LOD')!)).toBeNull()
  })

  it('says how a column was counted', () => {
    const { numbers, note } = numbersWithLimits('Titre', [
      1,
      '2',
      '<0.5',
      '<LOD',
    ])

    expect(numbers).toEqual([1, 2, 0.25])
    expect(note).toMatchObject({ censored: 2, total: 4, mostly: false })
    expect(limitNoteText(note!)).toContain(
      '2 of 4 Titre results are at a limit',
    )
  })

  it('flags a mostly limited column', () => {
    const { note } = numbersWithLimits('X', [1, '<1', '<1'])

    expect(note?.mostly).toBe(true)
    expect(limitNoteText(note!)).toContain('mean and spread are unreliable')
  })

  it('gives no note when nothing is limited', () => {
    expect(numbersWithLimits('X', [1, 2]).note).toBeNull()
  })
})

describe('splitForColumns', () => {
  it('splits sign and number for a typed column', () => {
    expect(splitForColumns('<0.5')).toEqual({ value: '0.5', qualifier: '<' })
    expect(splitForColumns('<LOD')).toEqual({ value: '', qualifier: '<LOD' })
    expect(splitForColumns('7')).toEqual({ value: '7', qualifier: '' })
  })
})
