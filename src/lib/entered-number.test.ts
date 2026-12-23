import { describe, expect, it } from 'vitest'

import { cellNumber, enteredNumberText, isNumberText } from './entered-number'

describe('entered numbers', () => {
  it('keeps a number as typed only when the plain number would lose zeros', () => {
    expect(enteredNumberText('1.0')).toBe('1.0')
    expect(enteredNumberText('5.00')).toBe('5.00')
    expect(enteredNumberText(' 2.50 ')).toBe('2.50')
    expect(enteredNumberText('-0.10')).toBe('-0.10')
    expect(enteredNumberText('10.')).toBeNull()
    expect(enteredNumberText('1')).toBeNull()
    expect(enteredNumberText('2.5')).toBeNull()
    expect(enteredNumberText('100')).toBeNull()
    expect(enteredNumberText('007.0')).toBeNull()
    expect(enteredNumberText('1.0 mg')).toBeNull()
    expect(enteredNumberText(1)).toBeNull()
  })

  it('reads a stored number or its typed text as the same number', () => {
    expect(cellNumber(2.5)).toBe(2.5)
    expect(cellNumber('2.50')).toBe(2.5)
    expect(cellNumber('1.0')).toBe(1)
    expect(cellNumber('abc')).toBeNull()
    expect(cellNumber('')).toBeNull()
    expect(cellNumber(Number.NaN)).toBeNull()
    expect(cellNumber(null)).toBeNull()
    expect(isNumberText('1e3')).toBe(false)
  })
})

describe('results at a limit in a number column', () => {
  it('skips the number checks for a limited result only', async () => {
    const { isLimitedResult } = await import('./entered-number')

    expect(isLimitedResult('decimal', '<0.5')).toBe(true)
    expect(isLimitedResult('integer', '>100')).toBe(true)
    expect(isLimitedResult('decimal', '<LOD')).toBe(true)
    expect(isLimitedResult('decimal', '0.5')).toBe(false)
    expect(isLimitedResult('decimal', 0.5)).toBe(false)
    expect(isLimitedResult('text', '<0.5')).toBe(false)
  })
})
