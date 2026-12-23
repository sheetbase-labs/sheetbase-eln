// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

import {
  calculateSheetSnapshot,
  plainSheetComposition,
} from './sheet-calculation.server'
import { parseSheetInstanceState } from './sheet-instance'

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test'
  process.env.FORMULA_DATABASE_URL =
    'postgresql://test:test@localhost:5432/test'
  process.env.BETTER_AUTH_SECRET = 'test-secret-at-least-thirty-two-characters'
  process.env.PGRST_JWT_SECRET = 'test-jwt-secret-at-least-thirty-two-chars'
})

const ids = {
  instance: 'b1000000-0000-4000-8000-000000000001',
  input: 'b2000000-0000-4000-8000-000000000001',
  calculation: 'b3000000-0000-4000-8000-000000000001',
  rowA: 'b4000000-0000-4000-8000-000000000001',
  rowB: 'b4000000-0000-4000-8000-000000000002',
  rowC: 'b4000000-0000-4000-8000-000000000003',
}

const field = (fieldId: string, computed: boolean) => ({
  fieldId,
  key: computed ? 'doubled' : 'titre',
  label: computed ? 'Doubled' : 'Titre',
  description: null,
  logicalType: 'decimal' as const,
  nullable: true,
  defaultValue: null,
  cardinality: 'one' as const,
  quantity: null,
  validation: {},
  category: null,
  relationship: null,
  computation: computed
    ? { mode: 'computed' as const, expressionId: fieldId }
    : { mode: 'stored' as const },
  lifecycle: 'active' as const,
})

// A plain notebook sheet has no sheet definition: its columns and formulas
// live only in the sheet's own state.
const state = parseSheetInstanceState({
  bindings: [],
  localFields: [field(ids.input, false)],
  localValues: {
    [ids.rowA]: { [ids.input]: 4 },
    [ids.rowB]: { [ids.input]: '1.0' },
    [ids.rowC]: {},
  },
  instanceCalculations: [
    {
      id: ids.calculation,
      key: 'doubled',
      label: 'Doubled',
      lifecycle: 'active',
      outputField: field(ids.calculation, true),
      dependencies: [{ kind: 'local-field', id: ids.input }],
      expression: { language: 'sheetbase-formula-v1', source: '=A1*2' },
    },
  ],
  calculationOverrides: {},
  presentation: {
    columnOrder: [],
    hiddenColumnIds: [],
    columnWidths: {},
    frozenColumnCount: 0,
    density: 'standard',
  },
  provenance: { createdFrom: 'ad_hoc' },
})

describe('calculating a plain sheet with no sheet definition', () => {
  const results = calculateSheetSnapshot({
    instanceId: ids.instance,
    workspaceId: 'workspace-1',
    definitionVersionId: null,
    revision: 3,
    state,
    composition: plainSheetComposition({
      instanceId: ids.instance,
      revision: 3,
      offset: 0,
      limit: 200,
    }),
    flags: [],
  })

  const valueFor = (rowKey: string) =>
    results.find((result) => result.rowKey === rowKey)

  it('calculates a formula from the sheet columns', () => {
    expect(valueFor(ids.rowA)).toMatchObject({
      calculationId: ids.calculation,
      scope: 'instance',
      resultKind: 'value',
      value: 8,
    })
  })

  it('reads a number kept as typed text as its number', () => {
    expect(valueFor(ids.rowB)).toMatchObject({ value: 2 })
  })

  it('leaves a row with no input without a value', () => {
    const empty = valueFor(ids.rowC)

    expect(empty === undefined || empty.value === null).toBe(true)
  })
})
