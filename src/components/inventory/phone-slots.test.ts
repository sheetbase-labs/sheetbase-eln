import { describe, expect, it } from 'vitest'

import { phoneSlots } from './phone-slots'

const always = () => true

describe('phoneSlots', () => {
  it('gives a list row its ID, its name, its status and two facts', () => {
    const slots = phoneSlots(
      [
        { id: 'id' },
        { id: 'title', meta: { grow: true } },
        { id: 'status' },
        { id: 'owner' },
        { id: 'location' },
        { id: 'updated' },
      ],
      always,
    )

    expect(slots).toEqual({
      id: 'id',
      name: 'title',
      status: 'status',
      facts: ['owner', 'location'],
      ticks: [],
      controls: [],
    })
  })

  it('puts the facts a list asked for first', () => {
    const slots = phoneSlots(
      [
        { id: 'id' },
        { id: 'with', meta: { grow: true } },
        { id: 'direction' },
        { id: 'carrier' },
        { id: 'expected', meta: { phone: 'fact' } },
      ],
      always,
    )

    expect(slots.facts).toEqual(['expected', 'direction'])
  })

  it('keeps every column of a table inside a page', () => {
    const slots = phoneSlots(
      [
        { id: 'when' },
        { id: 'who' },
        { id: 'change' },
        { id: 'from' },
        { id: 'to' },
        { id: 'reason' },
        { id: 'actions' },
      ],
      () => false,
      true,
    )

    expect(slots).toEqual({
      id: undefined,
      name: 'change',
      status: undefined,
      facts: ['when', 'who', 'from', 'to', 'reason'],
      ticks: [],
      controls: ['actions'],
    })
  })

  it('lets a column say which part it plays', () => {
    const slots = phoneSlots(
      [
        { id: 'on', meta: { phone: 'control' } },
        { id: 'rule' },
        { id: 'watcher', meta: { phone: 'name' } },
        { id: 'spare', meta: { phone: 'skip' } },
      ],
      always,
      true,
    )

    expect(slots).toMatchObject({
      name: 'watcher',
      facts: ['rule'],
      ticks: ['on'],
      controls: [],
    })
  })
})
