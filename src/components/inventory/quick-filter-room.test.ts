import { describe, expect, it } from 'vitest'

import { filterLayouts } from './quick-filter-room'

describe('filterLayouts', () => {
  it('folds filters one at a time, then gives the toolbar its own line', () => {
    expect(
      filterLayouts(2).map(
        ({ count, tight, own }) =>
          `${count}${tight ? ' tight' : ''}${own ? ' own' : ''}`,
      ),
    ).toEqual(['2', '2 tight', '1 tight', '2 own', '1 own', '0 own'])
  })

  it('still tries icons, then its own line, for a list with no filters', () => {
    expect(filterLayouts(0)).toEqual([
      { count: 0, tight: false, own: false },
      { count: 0, tight: true, own: false },
      { count: 0, tight: false, own: true },
    ])
  })

  it('never leaves the tabs row without a filter the list has', () => {
    const shared = filterLayouts(3).filter(({ own }) => !own)

    expect(shared.every(({ count }) => count > 0)).toBe(true)
  })
})
