import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  EXECUTION_TIMEOUT_SECONDS,
  INPUT_FIELD_LIMIT,
  INPUT_ROW_LIMIT,
  PAYLOAD_BYTE_LIMIT,
  RESULT_CELL_LIMIT,
} from '../src/lib/pipeline-limits'
import { LIMITS } from './pipeline-python-runner.mjs'

const worker = readFileSync(
  resolve(process.cwd(), 'docker/pipeline-python/worker.py'),
  'utf8',
)

function pythonConstant(name: string): number {
  const match = new RegExp(`^${name}\\s*=\\s*([0-9_ *]+)$`, 'm').exec(worker)

  expect(
    match,
    `${name} is not set in docker/pipeline-python/worker.py`,
  ).not.toBeNull()

  return match![1]
    .split('*')
    .map((part) => Number(part.trim().replaceAll('_', '')))
    .reduce((product, part) => product * part, 1)
}

describe('pipeline Python limits', () => {
  it('the runner broker uses the limits the app checks', () => {
    expect(LIMITS.bytes).toBe(PAYLOAD_BYTE_LIMIT)
    expect(LIMITS.rows).toBe(INPUT_ROW_LIMIT)
    expect(LIMITS.fields).toBe(INPUT_FIELD_LIMIT)
    expect(LIMITS.cells).toBe(RESULT_CELL_LIMIT)
    expect(LIMITS.timeoutMs).toBe(EXECUTION_TIMEOUT_SECONDS * 1000)
  })

  it('the worker in the container uses the same limits', () => {
    expect(pythonConstant('MAX_BYTES')).toBe(PAYLOAD_BYTE_LIMIT)
    expect(pythonConstant('MAX_ROWS')).toBe(INPUT_ROW_LIMIT)
    expect(pythonConstant('MAX_FIELDS')).toBe(INPUT_FIELD_LIMIT)
    expect(pythonConstant('MAX_CELLS')).toBe(RESULT_CELL_LIMIT)
  })
})
