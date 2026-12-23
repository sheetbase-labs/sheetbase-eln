import { z } from 'zod'
import { describe, expect, it } from 'vitest'

import { sheetDefinitionSnapshot } from './analysis-block'
import type { CurveDefinition } from './analysis-definition'
import { runFrozenSheetAnalysis } from './frozen-sheet-analysis'
import { validSheetInstanceState } from './sheet-instance.test'

function definition(sourceKind: 'sheet' | undefined): CurveDefinition {
  return {
    definitionVersion: 1,
    kind: 'curve',
    datasets: [
      sourceKind
        ? { datasetId: 'sheet-1', sourceKind }
        : { datasetId: 'sheet-1' },
    ],
    dose: { fieldId: 'x' },
    response: { fieldId: 'y' },
    model: 'michaelis_menten',
    label: null,
    group: null,
  }
}

describe('keeping a fit with its block', () => {
  it('keeps the settings when the analysis reads a notebook sheet', () => {
    expect(sheetDefinitionSnapshot(definition('sheet'))).toMatchObject({
      kind: 'curve',
      model: 'michaelis_menten',
    })
  })

  it('keeps nothing for a dataset, which freezes as a version', () => {
    expect(sheetDefinitionSnapshot(definition(undefined))).toBeUndefined()
    expect(sheetDefinitionSnapshot(undefined)).toBeUndefined()
  })
})

describe('running a fit over the frozen sheet', () => {
  it('returns nothing when the sheet was not frozen with the revision', () => {
    expect(runFrozenSheetAnalysis(definition('sheet'), [])).toBeNull()
  })

  it('returns nothing for an analysis that reads a dataset', () => {
    const evidence = [
      {
        blockId: 'b',
        instanceId: 'sheet-1',
        instanceRevision: 1,
        sourceDefinitionVersionId: null,
        instanceState: z
          .record(z.string(), z.json())
          .parse(validSheetInstanceState()),
        datasetBindings: [],
      },
    ]

    expect(runFrozenSheetAnalysis(definition(undefined), evidence)).toBeNull()
  })
})
