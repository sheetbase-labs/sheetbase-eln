import { expect, it } from 'vitest'

import type { ResolvedDataset } from '#/lib/chart-data'
import { CHART_ROW_ID_KEY } from '#/lib/visualisation-pipeline'

import { seriesSummary } from './results-summary'

const dataset: ResolvedDataset = {
  source: {
    datasetId: 'ds',
    name: 'Filter runs',
    workspaceId: 'w',
    schemaVersionId: 's',
    schemaVersionNumber: 1,
    revision: 1,
    columns: [
      { id: 'train', label: 'Train', logicalType: 'text' },
      { id: 'load', label: 'Load', logicalType: 'decimal' },
      { id: 'yield', label: 'Step yield', logicalType: 'decimal', unit: '%' },
    ],
  },
  rows: [
    { [CHART_ROW_ID_KEY]: '1', train: 'A', load: 50, yield: 86 },
    { [CHART_ROW_ID_KEY]: '2', train: 'A', load: 100, yield: 75.6 },
    { [CHART_ROW_ID_KEY]: '3', train: 'B', load: 50, yield: 90.7 },
  ],
  truncated: false,
  totalCount: 3,
}

it('gives the range of each measured column per series, without the x axis', () => {
  const summary = seriesSummary(dataset, {
    x: { fieldId: 'load' },
    series: { fieldId: 'train' },
  })

  expect(summary?.columns.map((column) => column.label)).toEqual(['Step yield'])
  expect(summary?.rows).toEqual([
    { series: 'A', rows: 2, ranges: { yield: '75.6–86' } },
    { series: 'B', rows: 1, ranges: { yield: '90.7' } },
  ])
})

it('has nothing to compare without a series', () => {
  expect(seriesSummary(dataset, { x: { fieldId: 'load' } })).toBeNull()
})
