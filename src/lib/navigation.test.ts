import { describe, expect, it } from 'vitest'

import {
  datasetPath,
  notebookTemplatePath,
  objectContextBreadcrumbs,
  objectPath,
  projectPath,
  recordDestination,
  recordPath,
  searchResultDestination,
  sheetPath,
} from './navigation'

describe('canonical navigation destinations', () => {
  it('keeps project and working-object identity in stable UUID paths', () => {
    expect(projectPath('project-id')).toBe('/projects/project-id')
    expect(recordPath('record-id')).toBe('/records/record-id')
    expect(sheetPath('sheet-id')).toBe('/sheets/sheet-id')
    expect(datasetPath('dataset-id')).toBe('/datasets/dataset-id')
  })

  it('routes workspace catalogue records to their owning surface', () => {
    expect(recordDestination('sample', 'sample-id')).toBe('/samples/sample-id')
    expect(recordDestination('material', 'material-id')).toBe(
      '/materials/material-id',
    )
    expect(recordDestination('protocol_template', 'protocol-id')).toBe(
      '/protocols/protocol-id',
    )
  })

  it('routes notebook-backed records by record ID, not mutable placement', () => {
    for (const kind of ['study', 'file']) {
      expect(recordDestination(kind, 'record-id')).toBe('/records/record-id')
    }
  })

  it('opens a report on the report builder', () => {
    expect(recordDestination('report', 'report-id')).toBe('/reports/report-id')
  })

  it('opens an experiment on its one page, never the record route', () => {
    expect(recordDestination('experiment', 'exp-id')).toBe(
      '/experiments/exp-id',
    )
  })

  it('distinguishes canonical versioned templates from legacy template records', () => {
    expect(notebookTemplatePath('template-id')).toBe('/templates/template-id')
    expect(searchResultDestination('template', 'template-id')).toBe(
      '/templates/template-id',
    )
    expect(searchResultDestination('record', 'record-id')).toBe(
      '/records/record-id',
    )
  })

  it('opens a project, a pipeline or an analysis hit on its own page', () => {
    expect(searchResultDestination('project', 'p-1')).toBe('/projects/p-1')
    expect(searchResultDestination('pipeline', 'pl-1')).toBe(
      '/pipelines/pl-1/steps',
    )
    expect(searchResultDestination('analysis', 'a-1')).toBe('/analysis/a-1')
  })

  it('encodes IDs without depending on display labels', () => {
    expect(recordPath('stable/id')).toBe('/records/stable%2Fid')
  })

  it('resolves supported aliases without inventing destinations for unknown kinds', () => {
    expect(objectPath('protocol', 'protocol/id')).toBe(
      '/protocols/protocol%2Fid',
    )
    expect(objectPath('reagent', 'reagent/id')).toBe('/materials/reagent%2Fid')
    expect(objectPath('analysis_view', 'analysis/id')).toBe(
      '/analysis/analysis%2Fid',
    )
    expect(objectPath('dataset_import', 'dataset/id')).toBe(
      '/datasets/dataset%2Fid',
    )
    expect(objectPath('unknown-kind', 'id')).toBeNull()
    expect(objectPath('toString', 'id')).toBeNull()
  })

  it('keeps comment identity separate from its visible live or frozen owner', () => {
    const comment = '56000000-0000-4000-8000-000000000041'
    const owner = '56000000-0000-4000-8000-000000000042'

    for (const destination of [
      `/sheets/${owner}?commentId=${comment}`,
      `/review/${owner}?tab=comments&commentId=${comment}`,
      `/review/${owner}`,
      `/records/${owner}`,
    ]) {
      expect(searchResultDestination('comment', comment, destination)).toBe(
        destination,
      )
    }
  })

  it('rejects comment links with missing, foreign, mismatched or invented context', () => {
    const comment = '56000000-0000-4000-8000-000000000041'
    const owner = '56000000-0000-4000-8000-000000000042'

    for (const destination of [
      undefined,
      `https://example.test/sheets/${owner}?commentId=${comment}`,
      `//example.test/sheets/${owner}?commentId=${comment}`,
      `javascript:alert(1)`,
      `/records/${owner}?commentId=${comment}`,
      `/sheets/A1?commentId=${comment}`,
      `/sheets/${owner}`,
      `/records/EXP-0142`,
      `/records/${owner}/history`,
      `/search`,
      `/sheets/${owner}?commentId=${owner}`,
      `/sheets/${owner}?commentId=${comment}&projectId=${owner}`,
      `/review/${owner}?tab=diff&commentId=${comment}`,
      `/review/${owner}?commentId=${comment}`,
    ]) {
      expect(() =>
        searchResultDestination('comment', comment, destination),
      ).toThrow()
    }
  })
})

describe('object context breadcrumbs (NAV-02)', () => {
  it('derives sheet context from the instance stable IDs, not history', () => {
    expect(
      objectContextBreadcrumbs({
        objectLabel: 'Purification sheet',
        project: { id: 'project-1', title: 'Lentivector Purification' },
        owningRecord: { id: 'record-1', title: 'Run 042' },
      }),
    ).toEqual([
      { label: 'Projects', to: '/projects' },
      { label: 'Lentivector Purification', to: '/projects/project-1' },
      { label: 'Run 042', to: '/records/record-1' },
      { label: 'Purification sheet' },
    ])
  })

  it('keeps partial context resolvable', () => {
    expect(
      objectContextBreadcrumbs({
        objectLabel: 'Sheet',
        project: { id: 'project-1', title: 'Assays' },
        owningRecord: null,
      }),
    ).toEqual([
      { label: 'Projects', to: '/projects' },
      { label: 'Assays', to: '/projects/project-1' },
      { label: 'Sheet' },
    ])
  })

  it('falls back to plane-only crumbs without context IDs', () => {
    expect(objectContextBreadcrumbs({ objectLabel: 'Sheet' })).toEqual([
      { label: 'Sheet' },
    ])
  })
})
