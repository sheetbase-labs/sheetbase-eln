import { describe, expect, it } from 'vitest'

import { uploadTargetState } from './import-flow-data'

const base = {
  datasetCount: 0,
  structureCount: 0,
  datasetId: '',
  schemaVersionId: '',
  newName: '',
}

describe('uploadTargetState', () => {
  it('shows no default while the lists load, so it cannot flip under a choice', () => {
    expect(uploadTargetState({ ...base, mode: null, loading: true })).toEqual({
      effectiveMode: null,
      targetReady: false,
    })
  })

  it('keeps a choice made while the lists load', () => {
    expect(uploadTargetState({ ...base, mode: 'file', loading: true })).toEqual(
      { effectiveMode: 'file', targetReady: true },
    )
  })

  it('picks the default once the lists have loaded', () => {
    expect(
      uploadTargetState({ ...base, mode: null, datasetCount: 3 }).effectiveMode,
    ).toBe('append')
    expect(
      uploadTargetState({ ...base, mode: null, structureCount: 2 })
        .effectiveMode,
    ).toBe('new')
    expect(uploadTargetState({ ...base, mode: null }).effectiveMode).toBe(
      'file',
    )
  })
})
