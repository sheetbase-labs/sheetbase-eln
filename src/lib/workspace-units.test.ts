import { describe, expect, it } from 'vitest'

import { validateUnitInput } from './workspace-units'
import type { WorkspaceUnitInput } from './workspace-units'

const base: WorkspaceUnitInput = {
  symbol: 'vial',
  dimension: 'count',
  factor: '1',
  aliases: '',
  ucum: '',
}

describe('validateUnitInput', () => {
  it('accepts a unit with no UCUM code, or with one', () => {
    expect(validateUnitInput(base)).toBeNull()
    expect(validateUnitInput({ ...base, ucum: '{vial}' })).toBeNull()
  })

  it('refuses a UCUM code with a space in it', () => {
    expect(validateUnitInput({ ...base, ucum: 'a b' })).toBe('ucum')
  })
})
