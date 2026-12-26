import { describe, expect, it } from 'vitest'

import { allTabCount, searchPageParts } from './-search-page-model'

const quiet = {
  plugins: { on: true, pending: false, hits: 0, problems: 0 },
  meaning: { on: true, pending: false, hits: 0 },
}

describe('searchPageParts', () => {
  it('shows only what the plugin found when words found nothing', () => {
    expect(
      searchPageParts({
        ...quiet,
        missed: true,
        plugins: { ...quiet.plugins, hits: 10 },
      }),
    ).toEqual({
      waiting: false,
      noMatches: false,
      meaning: false,
      plugins: true,
    })
  })

  it('waits for the plugins before saying there are no matches', () => {
    const parts = searchPageParts({
      ...quiet,
      missed: true,
      plugins: { ...quiet.plugins, pending: true },
    })

    expect(parts.waiting).toBe(true)
    expect(parts.noMatches).toBe(false)
  })

  it('says there are no matches once nothing answered, and why a plugin could not', () => {
    const parts = searchPageParts({
      ...quiet,
      missed: true,
      plugins: { ...quiet.plugins, problems: 1 },
    })

    expect(parts.noMatches).toBe(true)
    expect(parts.plugins).toBe(true)
  })

  it('leaves out the plugin section when it adds nothing to the words found', () => {
    expect(searchPageParts({ ...quiet, missed: false })).toEqual({
      waiting: false,
      noMatches: false,
      meaning: true,
      plugins: false,
    })
  })
})

describe('allTabCount', () => {
  const plugins = { on: true, pending: false, hits: 0 }

  it('counts what plugins found along with the words found', () => {
    expect(allTabCount(0, { ...plugins, hits: 10 })).toBe(10)
    expect(allTabCount(3, { ...plugins, hits: 2 })).toBe(5)
  })

  it('does not say 0 while a plugin is still looking', () => {
    expect(allTabCount(0, { ...plugins, pending: true })).toBeUndefined()
    expect(allTabCount(3, { ...plugins, pending: true })).toBe(3)
  })

  it('leaves the count alone when no plugin searches', () => {
    expect(allTabCount(0, { on: false, pending: true, hits: 0 })).toBe(0)
    expect(allTabCount(undefined, plugins)).toBeUndefined()
  })
})
