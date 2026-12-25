import { describe, expect, it } from 'vitest'

import { codeStepTitle, describeStatement } from './step-title'

describe('codeStepTitle', () => {
  it('uses the name the person gave the step', () => {
    expect(
      codeStepTitle({
        name: 'fit_yield_vs_load',
        statement: 'SELECT * FROM previous',
      }),
    ).toBe('Fit yield vs load')
  })

  it('says what the code does when the app named the step', () => {
    expect(
      codeStepTitle({
        name: 'sql_1',
        statement: 'SELECT batch, load, step_yield FROM measurements',
      }),
    ).toBe('batch, load and step_yield from measurements')
  })

  it('falls back to the name for an empty step', () => {
    expect(codeStepTitle({ name: 'python_2', statement: '' })).toBe('Python 2')
  })
})

describe('describeStatement', () => {
  it('describes a plain select', () => {
    expect(describeStatement('select * from previous')).toBe(
      'Every row, unchanged',
    )
    expect(describeStatement('SELECT *\nFROM plate_reads;')).toBe(
      'Every row from plate_reads',
    )
  })

  it('keeps the first line of anything else', () => {
    expect(
      describeStatement('-- yield\nSELECT load, avg(y) AS y FROM previous'),
    ).toBe('SELECT load, avg(y) AS y FROM previous')
    expect(describeStatement('import polars\nout = previous')).toBe(
      'out = previous',
    )
  })
})
