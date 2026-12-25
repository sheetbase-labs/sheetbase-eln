import { describe, expect, it } from 'vitest'
import {
  andCondition,
  emptyCondition,
  emptyRoot,
} from '@sheetbase-labs/sheetbase-shared'
import type {
  FilterOperator,
  GroupNode,
  SheetbaseField,
} from '@sheetbase-labs/sheetbase-shared'

import { pillRule, quickFields, withoutPills, withPill } from './quick-filter'

const choice = (id: string): SheetbaseField => ({
  id,
  label: id,
  dataType: 'text',
  loadOptions: async () => [],
})

function rules(...list: [string, FilterOperator, string][]): GroupNode {
  return list.reduce<GroupNode>(
    (root, [field, operator, value]) =>
      andCondition(root, { ...emptyCondition(field), operator, value }),
    emptyRoot(),
  )
}

describe('quick filters', () => {
  it('offers everyday fields in one order, and never an ID or a title', () => {
    const fields = ['number', 'title', 'owner', 'type', 'project', 'status']

    expect(quickFields(fields.map(choice)).map((field) => field.id)).toEqual([
      'status',
      'project',
      'owner',
    ])
  })

  it('skips an everyday field that has no choices to offer', () => {
    expect(
      quickFields([{ id: 'status', label: 'Status', dataType: 'text' }]),
    ).toEqual([])
  })

  it('stands only for a single "is" rule', () => {
    expect(pillRule(rules(['status', 'eq', 'stored']), 'status')?.value).toBe(
      'stored',
    )
    expect(
      pillRule(rules(['status', 'neq', 'stored']), 'status'),
    ).toBeUndefined()
    expect(
      pillRule(
        { ...rules(['status', 'eq', 'stored']), combinator: 'OR' },
        'status',
      ),
    ).toBeUndefined()
  })

  it('changes and clears its own rule and keeps the others', () => {
    const start = rules(['status', 'eq', 'stored'], ['name', 'contains', 'HEK'])
    const changed = withPill(start, 'status', 'reserved')

    expect(pillRule(changed, 'status')?.value).toBe('reserved')
    expect(changed?.children).toHaveLength(2)

    const cleared = withPill(changed, 'status', undefined)

    expect(cleared?.children).toHaveLength(1)
    expect(withPill(rules(['status', 'eq', 'x']), 'status', undefined)).toBe(
      undefined,
    )
  })

  it('leaves only the rules no menu shows for the chips, ids intact', () => {
    const start = rules(['status', 'eq', 'stored'], ['name', 'contains', 'HEK'])
    const rest = withoutPills(start, ['status', 'project'])

    expect(rest?.children.map((child) => child.id)).toEqual([
      start.children[1]?.id,
    ])
    expect(
      withoutPills(rules(['status', 'neq', 'stored']), ['status'])?.children,
    ).toHaveLength(1)
  })
})
