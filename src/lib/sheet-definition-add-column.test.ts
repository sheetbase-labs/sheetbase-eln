import { describe, expect, it } from 'vitest'

import { parseSheetDefinitionConfiguration } from './sheet-definition'
import {
  addSheetColumn,
  columnKeyFor,
  setSheetColumnList,
} from './sheet-definition-add-column'
import { columnCategoryFromList } from './term-lists'
import type { SharedTermList } from './term-lists'

const ID = '00000000-0000-4000-8000-0000000000a1'
const OTHER = '00000000-0000-4000-8000-0000000000a2'

function base() {
  return parseSheetDefinitionConfiguration({
    columns: [
      {
        id: ID,
        field: {
          key: 'condition',
          label: 'Condition',
          fieldId: ID,
          category: null,
          nullable: false,
          quantity: null,
          lifecycle: 'active',
          validation: {},
          cardinality: 'one',
          computation: { mode: 'stored' },
          description: null,
          logicalType: 'reference',
          defaultValue: null,
          relationship: {
            target: { kind: 'model', modelKey: 'material' },
            cardinality: 'one',
          },
        },
        source: { kind: 'declared' },
      },
    ],
    joins: [],
    actions: [],
    bindings: [],
    parameters: [],
    rowIdentity: { kind: 'local', columnIds: [ID] },
    calculations: [],
    presentation: {
      sorts: [],
      density: 'standard',
      filters: [],
      columnOrder: [ID],
      columnWidths: {},
      hiddenColumnIds: [],
      frozenColumnCount: 1,
    },
    formatVersion: 1,
    writeBackRules: [],
  })
}

describe('addSheetColumn', () => {
  it('appends a typed column, shown last, with its unit and range', () => {
    const next = addSheetColumn(
      base(),
      {
        label: 'Max ΔP',
        type: 'decimal',
        unit: 'bar',
        required: true,
        max: 1.5,
      },
      () => OTHER,
    )

    expect(next.columns.map((c) => c.id)).toEqual([ID, OTHER])
    expect(next.presentation.columnOrder).toEqual([ID, OTHER])

    const added = next.columns[1]

    expect(added.field.label).toBe('Max ΔP')
    expect(added.field.nullable).toBe(false)
    expect(added.field.quantity?.storageUnit).toBe('bar')
    expect(added.field.validation).toEqual({ max: 1.5 })
    expect(added.source.kind).toBe('declared')
  })

  it('ignores a unit and range on a text column', () => {
    const next = addSheetColumn(
      base(),
      { label: 'Note', type: 'text', unit: 'bar', required: false, min: 1 },
      () => OTHER,
    )

    expect(next.columns[1].field.quantity).toBeNull()
    expect(next.columns[1].field.validation).toEqual({})
  })

  it('refuses an empty or repeated name', () => {
    expect(() =>
      addSheetColumn(base(), { label: ' ', type: 'text', required: false }),
    ).toThrow(/needs a name/)
    expect(() =>
      addSheetColumn(base(), {
        label: 'condition',
        type: 'text',
        required: false,
      }),
    ).toThrow(/already in the sheet/)
  })
})

describe('addSheetColumn with a shared list', () => {
  const category = {
    kind: 'embedded' as const,
    vocabularyId: '00000000-0000-4000-8000-0000000000b1',
    options: [
      {
        id: '00000000-0000-4000-8000-0000000000b2',
        key: 'mouse',
        label: 'Mouse',
        displayOrder: 1,
        lifecycle: 'active' as const,
      },
    ],
  }

  it('adds a choice column that keeps the list it came from', () => {
    const next = addSheetColumn(
      base(),
      { label: 'Species', type: 'category', required: false, category },
      () => OTHER,
    )

    expect(next.columns[1].field.logicalType).toBe('category')
    expect(next.columns[1].field.category).toEqual(category)
  })

  it('needs a list for a choice column', () => {
    expect(() =>
      addSheetColumn(base(), {
        label: 'Species',
        type: 'category',
        required: false,
      }),
    ).toThrow(/shared list/)
  })
})

describe('setSheetColumnList', () => {
  const term = (id: string, key: string, label: string) => ({
    id,
    key,
    label,
    description: null,
    lifecycle: 'active' as const,
    ontology: null,
    shortForm: null,
    iri: null,
    ontologyLabel: null,
  })

  const list: SharedTermList = {
    id: '00000000-0000-4000-8000-0000000000c1',
    key: 'strain',
    label: 'Strain',
    description: null,
    lifecycle: 'active',
    terms: [
      term('00000000-0000-4000-8000-0000000000c2', 'balb-c', 'BALB/c'),
      term('00000000-0000-4000-8000-0000000000c3', 'c57', 'C57BL/6'),
    ],
  }

  const own = addSheetColumn(
    base(),
    {
      label: 'Strain',
      type: 'category',
      required: false,
      category: {
        kind: 'embedded',
        options: [
          {
            id: '00000000-0000-4000-8000-0000000000d1',
            key: 'old',
            label: 'Old choice',
            displayOrder: 1,
            lifecycle: 'active',
          },
        ],
      },
    },
    () => OTHER,
  )

  it('turns term keys into valid option keys', () => {
    expect(columnCategoryFromList(list).options.map((o) => o.key)).toEqual([
      'balb_c',
      'c57',
    ])
  })

  it('points a column at a list and keeps what it had as retired choices', () => {
    const next = setSheetColumnList(own, 'strain', list)
    const category = next.columns[1].field.category

    expect(category?.kind === 'embedded' && category.vocabularyId).toBe(list.id)
    expect(
      category?.kind === 'embedded' &&
        category.options.map((o) => [o.label, o.lifecycle]),
    ).toEqual([
      ['BALB/c', 'active'],
      ['C57BL/6', 'active'],
      ['Old choice', 'retired'],
    ])
  })

  it('takes a column off its list without losing a choice', () => {
    const linked = setSheetColumnList(own, 'Strain', list)
    const back = setSheetColumnList(linked, 'strain', null)
    const category = back.columns[1].field.category

    expect(category?.kind === 'embedded' && category.vocabularyId).toBeFalsy()
    expect(category?.kind === 'embedded' && category.options).toHaveLength(3)
  })

  it('refuses a column that is missing or not a choice', () => {
    expect(() => setSheetColumnList(own, 'nope', list)).toThrow(/No column/)
    expect(() => setSheetColumnList(own, 'condition', list)).toThrow(
      /not a choice column/,
    )
  })
})

describe('columnKeyFor', () => {
  it('joins words, drops marks and avoids a taken key', () => {
    expect(columnKeyFor('Turbidity out (NTU)', new Set())).toBe(
      'turbidity_out_ntu',
    )
    expect(columnKeyFor('Load', new Set(['load']))).toBe('load_2')
    expect(columnKeyFor('???', new Set())).toBe('column')
    expect(columnKeyFor('Max ΔP', new Set())).toBe('max_p')
    expect(columnKeyFor('3 day count', new Set())).toBe('column_3_day_count')
  })
})
