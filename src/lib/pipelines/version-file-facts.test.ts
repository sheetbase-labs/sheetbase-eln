import { describe, expect, it } from 'vitest'

import { readFileFacts } from './version-file-facts'

const FILE = `# Titre trend
pipeline: PL-0021
version: 5
include: [titre_limits]
starts:
  window: 1h
  min_new_rows: 5
parameters:
  titre_floor: { type: number }
inputs:
  previous: { required: true }
steps:
  - id: fit
    remote_job: { queue: hpc-short }
    secret: HPC_SUBMIT_KEY
outputs:
  - { mode: append, dataset_id: DS-0405 }
  - { mode: create, dataset_name: Batches at risk }

`

describe('readFileFacts', () => {
  it('finds what only the file holds, with its lines', () => {
    const facts = readFileFacts(FILE)

    expect(facts.outputs).toEqual({ from: 16, to: 18, count: 2 })
    expect(facts.parameters).toEqual({ from: 8, to: 9, count: 1 })
    expect(facts.include).toMatchObject({
      from: 4,
      to: 4,
      names: ['titre_limits'],
    })
    expect(facts.starts).toEqual({ from: 5, to: 7, count: 2 })
    expect(facts.secrets).toEqual(['HPC_SUBMIT_KEY'])
    expect(facts.headerLines).toBe(11)
    expect(facts.headerKeys).toEqual([
      'pipeline',
      'version',
      'include',
      'starts',
      'parameters',
      'inputs',
    ])
  })

  it('lists the outline, each step with its kind, and the secrets and connections by name', () => {
    const facts = readFileFacts(`${FILE}notify:\n  teams: x\n`)

    expect(facts.outline.map((item) => [item.key, item.line])).toEqual([
      ['include', 4],
      ['starts', 5],
      ['parameters', 8],
      ['inputs', 10],
      ['steps', 12],
      ['outputs', 16],
      ['notify', 20],
    ])
    expect(facts.steps).toEqual([{ id: 'fit', kind: 'remote_job', line: 13 }])
    expect(facts.references).toEqual([
      { type: 'secret', name: 'HPC_SUBMIT_KEY', line: 15 },
    ])
    expect(
      readFileFacts(
        'steps:\n  - id: lims\n    web_call:\n      connection: LIMS\n      secret: LIMS_READ_TOKEN\n',
      ).references,
    ).toEqual([
      { type: 'connection', name: 'LIMS', line: 4 },
      { type: 'secret', name: 'LIMS_READ_TOKEN', line: 5 },
    ])
  })

  it('answers for a file with none of it', () => {
    expect(readFileFacts('pipeline: PL-1\nsteps: []\n')).toEqual({
      outputs: undefined,
      parameters: undefined,
      include: undefined,
      starts: undefined,
      secrets: [],
      outline: [{ key: 'steps', line: 2 }],
      steps: [],
      references: [],
      headerLines: 1,
      headerKeys: ['pipeline'],
    })
  })
})
