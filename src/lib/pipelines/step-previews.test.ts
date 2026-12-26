import { describe, expect, it } from 'vitest'

import type { PipelineConfig, PipelineStep } from './config'
import { changedColumns, previewableConfig } from './step-previews'

const sql = (name: string): PipelineStep => ({
  name,
  kind: 'sql',
  statement: 'SELECT * FROM previous',
})

const config = (steps: PipelineStep[]): PipelineConfig => ({
  configVersion: 2,
  mode: 'standard',
  parameters: [],
  inputs: [
    {
      name: 'readings',
      required: true,
      datasetId: '00000000-0000-4000-8000-0000000000d1',
    },
  ],
  steps,
  output: { mode: 'create', datasetLabel: 'Kept', datasetName: 'Kept' },
})

const latest = { '00000000-0000-4000-8000-0000000000d1': 'version-9' }

describe('previewableConfig', () => {
  it('stops at the first step that reaches another system and never saves', () => {
    const request = previewableConfig(
      config([
        sql('first'),
        {
          name: 'call',
          kind: 'web_call',
          webCall: { connection: 'lims', method: 'POST', path: '/flags' },
        },
        sql('last'),
      ]),
      latest,
    )

    expect(request?.configuration.steps.map((s) => s.name)).toEqual(['first'])
    expect(request?.configuration.output.mode).toBe('none')
    expect(request?.inputVersions).toEqual({ readings: 'version-9' })
  })

  it('goes past steps that ask, act or notify without running them', () => {
    const request = previewableConfig(
      config([
        sql('first'),
        {
          name: 'confirm',
          kind: 'ask',
          ask: { fields: [], askedUserIds: ['u-1'] },
        },
        {
          name: 'task',
          kind: 'action',
          action: { operation: 'create_study_task', arguments: {} },
        },
        sql('last'),
      ]),
      latest,
    )

    expect(request?.configuration.steps.map((s) => s.name)).toEqual([
      'first',
      'last',
    ])
  })

  it('has nothing to run until every input has a dataset', () => {
    expect(previewableConfig(config([sql('first')]), {})).toBeNull()
  })
})

describe('changedColumns', () => {
  it('names the columns a step added', () => {
    const preview = (columns: string[]) => ({
      columns,
      rows: [],
      rowCount: 0,
      truncated: false,
    })

    expect(
      changedColumns(preview(['vessel']), preview(['vessel', 'ratio'])),
    ).toEqual(['ratio'])
  })
})
