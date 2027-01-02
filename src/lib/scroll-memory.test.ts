import { describe, expect, it } from 'vitest'

import { createScrollMemory } from './scroll-memory'

const at = (key: string, href = '/agent') => ({
  href,
  publicHref: href,
  external: false,
  pathname: href,
  search: {},
  searchStr: '',
  hash: '',
  state: { __TSR_key: key, __TSR_index: 0 },
})

describe('scroll memory', () => {
  it('puts scrolling back when a page first opens', () => {
    expect(createScrollMemory().restores({ location: at('list') })).toBe(true)
  })

  it('leaves scrolling alone when the open page reloads', () => {
    const memory = createScrollMemory()
    memory.rendered({ toLocation: at('list') })
    expect(memory.restores({ location: at('list') })).toBe(false)
  })

  it('puts scrolling back on the way to another page and back again', () => {
    const memory = createScrollMemory()
    memory.rendered({ toLocation: at('list') })
    expect(memory.restores({ location: at('record') })).toBe(true)
    memory.rendered({ toLocation: at('record') })
    expect(memory.restores({ location: at('list') })).toBe(true)
  })
})
