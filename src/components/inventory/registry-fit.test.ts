import { describe, expect, it } from 'vitest'

import { dropOrder } from './registry-fit'

describe('dropOrder', () => {
  const ids = ['id', 'name', 'details', 'due', 'status', 'owner', 'asked']

  it('drops from the right, never the ID, the name or the status', () => {
    expect(dropOrder(ids, [], {}).split('\u0000')).toEqual([
      'asked',
      'owner',
      'due',
      'details',
    ])
  })

  it('drops a column the page asked to keep last', () => {
    expect(dropOrder(ids, [], {}, ['due']).split('\u0000')).toEqual([
      'asked',
      'owner',
      'details',
      'due',
    ])
  })

  it('keeps them in the order the page gave, the first the longest', () => {
    expect(
      dropOrder(ids, [], {}, ['due', 'details', 'owner']).split('\u0000'),
    ).toEqual(['asked', 'owner', 'details', 'due'])
  })

  it('never drops a pinned column, such as the row buttons', () => {
    expect(
      dropOrder([...ids, 'actions'], ['actions'], {}).split('\u0000'),
    ).toEqual(['asked', 'owner', 'due', 'details'])
  })
})
