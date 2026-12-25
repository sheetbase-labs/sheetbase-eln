import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import {
  changedRevisionFixture,
  revisionFixture,
  technicalChurnRevisionFixture,
} from './revision-diff.test-fixtures'
import { diffRevisionEnvelopes } from './revision-diff'

describe('diffRevisionEnvelopes', () => {
  it('does not invent cell additions when only one revision has stable row identities', () => {
    const historical = revisionFixture()
    historical.scientificTables = []
    historical.formulas = []
    historical.sheetEvidence = [
      {
        blockId: 'historical-sheet',
        instanceId: 'instance',
        instanceRevision: 1,
        sourceDefinitionVersionId: 'definition',
        datasetBindings: [],
        instanceState: {},
        composedGrid: { columns: [{ id: 'recovery' }], rows: [[81.25], [100]] },
      },
    ]
    const current = structuredClone(historical)
    current.sheetEvidence![0].composedGrid = {
      columns: [{ id: 'recovery' }],
      rowKeys: ['day0', 'day28'],
      rows: [[100], [79.125]],
    }

    for (const [before, after] of [
      [historical, current],
      [current, historical],
    ]) {
      const diff = diffRevisionEnvelopes(before, after)
      expect(diff.unavailableSheetComparisons).toEqual(['historical-sheet'])
      expect(diff.changes).toEqual([])
      expect(diff.tableSummaries).toEqual([])
      expect(diff.unchanged).toBe(false)
    }
  })

  it('compares persisted composed source cells by frozen row and column identities', () => {
    const before = revisionFixture()
    before.scientificTables = []
    before.formulas = []
    before.sheetEvidence = [
      {
        blockId: 'bound-sheet',
        instanceId: 'instance',
        instanceRevision: 1,
        sourceDefinitionVersionId: 'definition',
        datasetBindings: [],
        instanceState: {},
        composedGrid: {
          columns: [
            { id: 'time', label: 'Time' },
            {
              id: 'recovery',
              label: 'Recovery',
              quantity: { storageUnit: '%' },
            },
          ],
          rowKeys: ['source:day0', 'source:day28'],
          rows: [
            [0, 100],
            [28, 81.25],
          ],
        },
      },
    ]
    const after = structuredClone(before)
    after.sheetEvidence = [
      {
        ...before.sheetEvidence[0],
        composedGrid: {
          columns: [
            {
              id: 'recovery',
              label: 'Recovery',
              quantity: { storageUnit: '%' },
            },
            { id: 'time', label: 'Time' },
          ],
          rowKeys: ['source:day28', 'source:day0'],
          rows: [
            [79.125, 28],
            [100, 0],
          ],
        },
      },
    ]
    const diff = diffRevisionEnvelopes(before, after)
    expect(diff.changes.filter((change) => change.rowId)).toEqual([
      expect.objectContaining({
        area: 'tables',
        tableId: 'bound-sheet',
        rowId: 'source:day28',
        columnId: 'recovery',
        before: 81.25,
        after: 79.125,
      }),
    ])
    expect(
      diff.changes.filter((change) => change.kind === 'moved'),
    ).toHaveLength(1)
    expect(diff.tableSummaries[0]).toMatchObject({
      modifiedCells: 1,
      addedRows: 0,
      removedRows: 0,
      schemaChanges: 1,
    })
  })

  it('reads a Sheet stored as bare fields and as composed columns the same way', () => {
    const field = {
      fieldId: 'titre',
      key: 'titre',
      label: 'Genome titre',
      logicalType: 'decimal',
      quantity: { storageUnit: 'vg/mL' },
    }

    const sheet = {
      blockId: 'sheet-block',
      instanceId: 'sheet-instance',
      instanceRevision: 1,
      sourceDefinitionVersionId: null,
      datasetBindings: [],
    }

    const composed = (titre: number, source: { kind: string }) => {
      const envelope = revisionFixture()
      envelope.sheetEvidence = [
        {
          ...sheet,
          instanceState: {},
          composedGrid: {
            columns: [{ id: 'titre', label: field.label, field, source }],
            rowKeys: ['row-1'],
            rows: [[titre]],
          },
        },
      ]

      return envelope
    }

    const bare = revisionFixture()

    bare.sheetEvidence = [
      {
        ...sheet,
        instanceState: {
          localFields: [field],
          localValues: { 'row-1': { titre: 7.5 } },
        },
      },
    ]

    const same = diffRevisionEnvelopes(composed(7.5, { kind: 'local' }), bare)

    expect(same.changes).toEqual([])

    const edited = diffRevisionEnvelopes(bare, composed(6.1, { kind: 'local' }))
    expect(edited.changes).toEqual([
      expect.objectContaining({
        label: 'Sheet — Row 1, Genome titre',
        before: 7.5,
        after: 6.1,
        beforeUnit: 'vg/mL',
        afterUnit: 'vg/mL',
      }),
    ])

    // Where a column's values come from is still a change worth seeing.
    const linked = diffRevisionEnvelopes(
      bare,
      composed(7.5, { kind: 'dataset' }),
    )

    expect(linked.changes).toEqual([
      expect.objectContaining({
        kind: 'added',
        path: ['columns', 'titre', 'source'],
      }),
    ])
  })

  it('compares frozen canonical Sheet cells by row key and field id, not display position', () => {
    const before = revisionFixture()
    before.scientificTables = []
    before.formulas = []
    before.sheetEvidence = [
      {
        blockId: 'sheet-block',
        instanceId: 'sheet-instance',
        instanceRevision: 2,
        sourceDefinitionVersionId: null,
        datasetBindings: [],
        instanceState: {
          localFields: [
            {
              fieldId: 'time',
              key: 'time',
              label: 'Time',
              logicalType: 'integer',
            },
            {
              fieldId: 'titer',
              key: 'titer',
              label: 'Log titer',
              logicalType: 'decimal',
            },
          ],
          localValues: {
            day28: { time: 28, titer: 5.9 },
            day0: { time: 0, titer: 7.2 },
          },
        },
      },
    ]
    const after = structuredClone(before)
    after.sheetEvidence = [
      {
        ...before.sheetEvidence[0],
        instanceRevision: 3,
        instanceState: {
          localFields: [
            {
              fieldId: 'titer',
              key: 'titer',
              label: 'Log titer',
              logicalType: 'decimal',
            },
            {
              fieldId: 'time',
              key: 'time',
              label: 'Time',
              logicalType: 'integer',
            },
          ],
          localValues: {
            day0: { time: 0, titer: 7.2 },
            day28: { time: 28, titer: 5.7 },
          },
        },
      },
    ]
    const diff = diffRevisionEnvelopes(before, after)
    expect(diff.tableSummaries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tableId: 'sheet-block',
          addedRows: 0,
          removedRows: 0,
          modifiedCells: 1,
        }),
      ]),
    )
    expect(diff.changes).toContainEqual(
      expect.objectContaining({
        area: 'tables',
        tableId: 'sheet-block',
        rowId: 'day28',
        columnId: 'titer',
        before: 5.9,
        after: 5.7,
      }),
    )
  })

  it('returns no meaningful changes for identical content or technical churn', () => {
    expect(diffRevisionEnvelopes(revisionFixture(), revisionFixture())).toEqual(
      {
        changes: [],
        counts: { added: 0, removed: 0, modified: 0, moved: 0 },
        tableSummaries: [],
        unavailableSheetComparisons: [],
        unchanged: true,
      },
    )
    expect(
      diffRevisionEnvelopes(revisionFixture(), technicalChurnRevisionFixture())
        .unchanged,
    ).toBe(true)
  })

  it('does not show the workflow moving the status as an edit', () => {
    const before = revisionFixture()
    const after = revisionFixture()
    before.record.status = 'in_progress'
    after.record.status = 'returned'

    expect(diffRevisionEnvelopes(before, after).unchanged).toBe(true)
  })

  it('preserves native scientific values and record identity coercion', () => {
    const before = revisionFixture()
    const after = revisionFixture()
    const reads: string[] = []
    const value = { sample: 'unmodified', amount: 7n }

    before.record.identityValue = 2n
    after.record.identityValue = value
    after.record.id = {
      toString() {
        reads.push('identity')

        return 'scientific-record'
      },
    }

    const diff = diffRevisionEnvelopes(before, after)
    const change = diff.changes.find((item) => item.path[0] === 'identityValue')

    expect(change).toMatchObject({ identity: 'scientific-record', before: 2n })
    expect(change?.after).toBe(value)
    expect(reads).toEqual(['identity'])
  })

  it('reports exact frozen Sheet calculation expression changes without evaluating formulas', () => {
    const before = revisionFixture()
    before.formulas = []
    before.sheetEvidence = [
      {
        blockId: 'sheet-block',
        instanceId: 'sheet-instance',
        instanceRevision: 2,
        sourceDefinitionVersionId: null,
        datasetBindings: [],
        instanceState: {
          instanceCalculations: [
            {
              id: 'recovery',
              label: 'Recovery',
              lifecycle: 'active',
              expression: {
                language: 'sheetbase-formula-v1',
                source: '=ROUND(A1 * 1.000, 4)',
              },
            },
          ],
        },
      },
    ]
    const after = structuredClone(before)
    after.sheetEvidence![0].instanceState = {
      instanceCalculations: [
        {
          id: 'recovery',
          label: 'Recovery',
          lifecycle: 'active',
          expression: {
            language: 'sheetbase-formula-v1',
            source: '=ROUND(A1 * 1.250, 4)',
          },
        },
      ],
    }
    expect(diffRevisionEnvelopes(before, after).changes).toContainEqual(
      expect.objectContaining({
        area: 'formulas',
        identity: 'sheet-block:recovery',
        path: ['expression', 'source'],
        before: '=ROUND(A1 * 1.000, 4)',
        after: '=ROUND(A1 * 1.250, 4)',
      }),
    )
  })

  it('compares metadata, text and checklist state through reviewer values', () => {
    const diff = diffRevisionEnvelopes(
      revisionFixture(),
      changedRevisionFixture(),
    )

    expect(diff.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          area: 'metadata',
          kind: 'modified',
          path: ['title'],
          before: 'Virus stability',
          after: 'Virus stability at 4 °C',
        }),
        expect.objectContaining({
          area: 'text',
          identity: 'block-text',
          before: 'Stored at 4 °C for 28 days.',
          after: 'Stored at 4 °C for 35 days.',
        }),
        expect.objectContaining({
          area: 'checklists',
          identity: 'block-checklist:text:Inspect plate:0',
          path: ['checked'],
          before: false,
          after: true,
        }),
      ]),
    )
  })

  it('uses stable block identities for add, remove and move changes', () => {
    const diff = diffRevisionEnvelopes(
      revisionFixture(),
      changedRevisionFixture(),
    )

    expect(diff.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          area: 'blocks',
          kind: 'added',
          identity: 'block-added',
        }),
        expect.objectContaining({
          area: 'blocks',
          kind: 'removed',
          identity: 'block-remove',
        }),
        expect.objectContaining({
          area: 'blocks',
          kind: 'moved',
          identity: 'block-results',
          beforeOrder: 2,
          afterOrder: 0,
        }),
      ]),
    )
    expect(
      diff.changes.some(
        (change) =>
          change.identity === 'block-results' &&
          (change.kind === 'added' || change.kind === 'removed'),
      ),
    ).toBe(false)
  })

  it('fails closed when a canonical entity has no stable identity', () => {
    const invalid = revisionFixture()
    Reflect.set(invalid, 'blocks', [
      ...invalid.blocks,
      { type: 'note', order: 4, payload: { text: 'Unidentifiable' } },
    ])
    expect(() => diffRevisionEnvelopes(revisionFixture(), invalid)).toThrow(
      /stable string identity/,
    )
  })

  it('keeps id-less checklist items stable across insertion and reordering', () => {
    const after = revisionFixture()
    after.blocks[1].payload = {
      items: [
        { text: 'Record temperature', checked: false },
        { text: 'Inspect plate', checked: true },
      ],
    }

    const checklist = diffRevisionEnvelopes(
      revisionFixture(),
      after,
    ).changes.filter((change) => change.area === 'checklists')

    expect(checklist).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'added',
          identity: 'block-checklist:text:Record temperature:0',
        }),
        expect.objectContaining({
          kind: 'modified',
          identity: 'block-checklist:text:Inspect plate:0',
          path: ['checked'],
        }),
      ]),
    )
    expect(checklist).toHaveLength(2)
  })

  it('reports a column reorder as a move without a duplicate modification', () => {
    const before = revisionFixture()
    const after = revisionFixture()

    const columns = z
      .array(z.record(z.string(), z.unknown()))
      .parse(after.scientificTables[0].columns)

    columns[0].display_order = 1
    columns[1].display_order = 0
    after.scientificTables[0].columns = [columns[1], columns[0]]

    const columnChanges = diffRevisionEnvelopes(before, after).changes.filter(
      (change) => change.columnId,
    )

    expect(columnChanges).toHaveLength(1)
    expect(columnChanges[0]).toMatchObject({ kind: 'moved' })
  })

  it('treats calculation input revision as scientific evidence', () => {
    const before = revisionFixture()
    const after = revisionFixture()
    before.record.calculationInputRevision = 4
    after.record.calculationInputRevision = 5
    expect(diffRevisionEnvelopes(before, after).changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          area: 'metadata',
          path: ['calculationInputRevision'],
          before: 4,
          after: 5,
        }),
      ]),
    )
  })

  it('compares links by their stable identity', () => {
    const diff = diffRevisionEnvelopes(
      revisionFixture(),
      changedRevisionFixture(),
    )

    expect(diff.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          area: 'links',
          identity: 'link-1',
          path: ['linkMetadata', 'role'],
          before: 'test article',
          after: 'reference standard',
        }),
      ]),
    )
  })

  it('summarises table changes and retains exact cell values and units', () => {
    const diff = diffRevisionEnvelopes(
      revisionFixture(),
      changedRevisionFixture(),
    )

    const summary = diff.tableSummaries[0]

    const cell = summary.changes.find(
      (change) => change.identity === 'table-1:row-2:column-titer',
    )

    expect(summary).toMatchObject({
      tableId: 'table-1',
      label: 'Timepoints',
      addedRows: 1,
      removedRows: 0,
      modifiedCells: 1,
    })
    expect(cell).toMatchObject({
      kind: 'modified',
      before: '9.5000E+05',
      after: '1.0250E+06',
      beforeUnit: 'TU/mL',
      afterUnit: 'TU/mL',
    })
  })

  it('preserves exact formula text and compares file evidence', () => {
    const diff = diffRevisionEnvelopes(
      revisionFixture(),
      changedRevisionFixture(),
    )

    expect(diff.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          area: 'formulas',
          identity: 'formula-1',
          path: ['formula_text'],
          before: '=ROUND([titer] * 1.000E+00, 4)',
          after: '=ROUND([titer] * 1.250E+00, 4)',
        }),
        expect.objectContaining({
          area: 'files',
          identity: 'file-1',
          path: ['checksum'],
          before: 'aaa111',
          after: 'bbb222',
        }),
      ]),
    )
  })

  it('produces the same ordered result for the same envelopes', () => {
    const before = revisionFixture()
    const after = changedRevisionFixture()
    expect(diffRevisionEnvelopes(before, after)).toEqual(
      diffRevisionEnvelopes(before, after),
    )
  })

  it('diffs scientific-table cells when columns are serialized with field_name (real DB shape)', () => {
    const before = revisionFixture()
    const after = changedRevisionFixture()
    const tableBefore = before.scientificTables[0]
    const tableAfter = after.scientificTables[0]

    const toFieldName = (columns: (typeof tableBefore)['columns']) =>
      z
        .array(z.record(z.string(), z.unknown()))
        .parse(columns)
        .map((column) => {
          const { api_name, ...rest } = column

          return { ...rest, field_name: api_name }
        })

    tableBefore.columns = toFieldName(tableBefore.columns)
    tableAfter.columns = toFieldName(tableAfter.columns)

    tableBefore.rows = [
      { id: 'row-1', timepoint: '0', titer: '1.2300E+06' },
      { id: 'row-2', timepoint: '7', titer: '9.5000E+05' },
    ]
    tableAfter.rows = [
      { id: 'row-1', timepoint: '0', titer: '1.2300E+06' },
      { id: 'row-2', timepoint: '7', titer: '1.0250E+06' },
      { id: 'row-3', timepoint: '14', titer: '8.1000E+05' },
    ]

    const diff = diffRevisionEnvelopes(before, after)
    const summary = diff.tableSummaries[0]

    const cell = summary.changes.find(
      (change) => change.identity === 'table-1:row-2:column-titer',
    )

    expect(summary).toMatchObject({
      tableId: 'table-1',
      addedRows: 1,
      modifiedCells: 1,
    })
    expect(cell).toMatchObject({
      kind: 'modified',
      before: '9.5000E+05',
      after: '1.0250E+06',
    })
  })
})
