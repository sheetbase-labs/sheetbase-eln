import { describe, expect, it } from 'vitest'

import { runScope } from './run-scope'
import type { PipelineScheduleWire } from '#/lib/pipelines/types'

const event: PipelineScheduleWire = {
  id: 's1',
  workspace_id: 'w-1',
  definition_id: 'd-1',
  kind: 'event',
  spec: { eventType: 'dataset.versioned', datasetId: 'ds-1' },
  enabled: true,
  last_run_at: null,
  next_run_at: null,
  last_evaluated_at: null,
  last_evaluated_sequence: null,
  input_watermarks: {},
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  created_by_user_id: null,
}

describe('runScope', () => {
  it('names the Datasets read and the one appended to', () => {
    const lines = runScope(
      { output: { mode: 'append', datasetId: 'ds-2' }, steps: [] },
      [event],
      new Map([
        ['ds-1', 'Titre'],
        ['ds-2', 'Step yield'],
      ]),
    )

    expect(lines.map((line) => line.text)).toEqual([
      'Reads Titre',
      'Appends to Step yield',
    ])
  })

  it('counts notification steps and says nothing for an empty config', () => {
    expect(runScope(null, [], new Map())).toEqual([])

    const lines = runScope(
      { steps: [{ kind: 'notify' }, { kind: 'notify' }] },
      [],
      new Map(),
    )

    expect(lines.map((line) => line.text)).toEqual([
      'Posts to 2 notification channels',
    ])
  })
})
