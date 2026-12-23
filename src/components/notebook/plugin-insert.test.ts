import { describe, expect, it } from 'vitest'

import { pluginInsertContent } from './plugin-insert'

describe('pluginInsertContent', () => {
  it('makes one paragraph per line and collapses blank runs', () => {
    const out = pluginInsertContent('a\r\n\n\n\nb  ')

    expect(out).toHaveLength(3)
    expect(out[0]).toEqual({
      type: 'paragraph',
      content: [{ type: 'text', text: 'a' }],
    })
    expect(out[1]).toEqual({ type: 'paragraph' })
    expect(out[2]).toEqual({
      type: 'paragraph',
      content: [{ type: 'text', text: 'b' }],
    })
  })
})
