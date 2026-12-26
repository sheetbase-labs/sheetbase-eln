import { describe, expect, it } from 'vitest'

import { actionsTaken } from './actions-taken'

describe('actionsTaken', () => {
  const steps = [
    {
      name: 'flag_1',
      kind: 'action' as const,
      action: { operation: 'flag_dataset_value', arguments: {} },
    },
  ]

  it('names each action and how often it ran', () => {
    expect(
      actionsTaken({ actions: { flag_1: [{}, {}], tell_team: {} } }, steps),
    ).toEqual([
      { action: 'Flag a value', count: 2 },
      { action: 'Tell team', count: 1 },
    ])
  })

  it('says nothing when no action ran', () => {
    expect(actionsTaken({ actions: { flag_1: [] } }, steps)).toEqual([])
    expect(actionsTaken({ actions: {} }, steps)).toEqual([])
    expect(actionsTaken({}, steps)).toEqual([])
  })
})
