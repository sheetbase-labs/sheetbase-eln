import { describe, expect, it } from 'vitest'

import { unknownPersonLabel } from './unknown-person'

describe('unknownPersonLabel', () => {
  it('never shows an id fragment as a name', () => {
    expect(unknownPersonLabel('00000000-0000-4000-8000-000000000999')).toBe(
      'Unknown user',
    )
    expect(unknownPersonLabel('journey-ab12cd34')).toBe('Unknown user')
  })

  it('keeps a short word such as system', () => {
    expect(unknownPersonLabel('system')).toBe('system')
  })
})
