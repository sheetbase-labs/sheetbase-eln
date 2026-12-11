import { describe, expect, it } from 'vitest'

import { bandRow, uniformColumnIds } from './registry-grid-data'
import type { RegistryColumn } from './registry-grid-data'

interface Row {
  id: string
  type: string
  owner: string
  stamp: string
}

const columns: RegistryColumn<Row>[] = [
  { id: 'id', accessorFn: (r) => r.id },
  { id: 'type', accessorFn: (r) => r.type, meta: { hideWhenUniform: true } },
  { id: 'owner', accessorFn: (r) => r.owner, meta: { hideWhenUniform: true } },
  { id: 'plain', accessorFn: (r) => r.type },
  {
    id: 'updated',
    accessorFn: (r) => r.stamp,
    meta: { hideWhenUniform: (r) => r.stamp.slice(0, 10) },
  },
]

const row = (id: string, owner: string, stamp: string): Row => ({
  id,
  type: 'Experiment',
  owner,
  stamp,
})

describe('uniformColumnIds', () => {
  it('names the opted-in columns that say the same thing on every row', () => {
    const rows = [
      row('a', 'Gareth', '2026-12-11T09:00'),
      row('b', 'Mei', '2026-12-11T17:30'),
      row('c', 'Gareth', '2026-12-11T10:00'),
    ]

    expect(uniformColumnIds(columns, rows)).toEqual(['type', 'updated'])
  })

  it('keeps a column that has not opted in, however uniform', () => {
    const rows = [row('a', 'x', '1'), row('b', 'y', '2'), row('c', 'z', '3')]

    expect(uniformColumnIds(columns, rows)).not.toContain('plain')
  })

  it('says nothing about a handful of rows, or about group bands', () => {
    expect(
      uniformColumnIds(columns, [row('a', 'x', '1'), row('b', 'x', '1')]),
    ).toEqual([])

    expect(
      uniformColumnIds(columns, [
        bandRow('Open', 3),
        row('a', 'x', '2026-12-11'),
        row('b', 'x', '2026-12-11'),
      ]),
    ).toEqual([])
  })
})
