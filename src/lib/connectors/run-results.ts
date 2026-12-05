import { pipelineJsonValueSchema } from '../pipelines/types'

import type { DataClient } from '../data-client'
import type { ParsedInstrumentPayload } from './registry'

export interface SampleCheck {
  name: string
  type: 'pass' | 'warning' | 'fail' | 'info'
  value?: number
  unit?: string
  message?: string
}

export interface SampleResult {
  sample: string
  checks: SampleCheck[]
}

export interface RunResultsOutcome {
  linked: number
  checks: number

  unknown: string[]
}

const SAMPLE_HEADER =
  /^(sample([\s_-]?(id|name|no|number|code))?|specimen|tube)$/i

const VERDICT_HEADER =
  /^(qc([\s_-]?(status|result|flag|verdict))?|pass[\s/_-]?fail|verdict|result|status|flag)$/i

const NOT_A_READING =
  /^(time|timestamp|date|datetime|well|position|row|col|column|index|id|no|number|dilution|dilution factor|operator|notes?|comments?|replicate|run|batch|lot)s?$/i

const NUMBER = /^[-+]?(\d+([.,]\d+)?|[.,]\d+)([eE][-+]?\d+)?$/

function verdictOf(cell: string): SampleCheck['type'] | null {
  const word = cell.trim().toLowerCase()

  if (/^(pass|passed|ok|accept|accepted|in spec|in range)$/.test(word))
    return 'pass'

  if (/^(fail|failed|reject|rejected|out of spec|out of range|oos)$/.test(word))
    return 'fail'

  if (/^(warn|warning|flag|flagged|check|review)$/.test(word)) return 'warning'

  return null
}

function readingOf(cell: string): number | null {
  const text = cell.trim()

  if (!NUMBER.test(text)) return null
  const value = Number(text.replace(',', '.'))

  return Number.isFinite(value) ? value : null
}

export function sampleResultsFromPayload(
  payload: ParsedInstrumentPayload,
): SampleResult[] {
  const sampleColumn = payload.headers.find((header) =>
    SAMPLE_HEADER.test(header.trim()),
  )

  if (!sampleColumn) return []

  const verdictColumn = payload.headers.find(
    (header) => header !== sampleColumn && VERDICT_HEADER.test(header.trim()),
  )

  const candidates = payload.headers.filter(
    (header) =>
      header !== sampleColumn &&
      header !== verdictColumn &&
      !NOT_A_READING.test(header.trim()),
  )

  const readings = candidates.filter((header) => {
    const filled = payload.rows
      .map((row) => (row[header] ?? '').trim())
      .filter(Boolean)

    return filled.length > 0 && filled.every((cell) => readingOf(cell) !== null)
  })

  const bySample = new Map<string, SampleCheck[]>()

  for (const row of payload.rows) {
    const sample = (row[sampleColumn] ?? '').trim()

    if (!sample) continue
    const checks = bySample.get(sample) ?? []

    for (const header of readings) {
      const value = readingOf(row[header] ?? '')

      if (value === null) continue
      const unit = payload.metadata[`${header} unit`]

      const check: SampleCheck = {
        name: header.trim(),
        type: 'info',
        value,
      }

      if (unit) check.unit = unit
      checks.push(check)
    }

    if (verdictColumn) {
      const cell = (row[verdictColumn] ?? '').trim()
      const type = verdictOf(cell)

      if (type) {
        const check: SampleCheck = {
          name: verdictColumn.trim(),
          type,
        }

        if (type !== 'pass') check.message = cell
        checks.push(check)
      }
    }

    bySample.set(sample, checks)
  }

  return [...bySample.entries()].map(([sample, checks]) => ({ sample, checks }))
}

const CHUNK = 400

export async function recordRunSampleResults(
  client: DataClient,
  input: { workspaceId: string; runId: string; results: SampleResult[] },
): Promise<RunResultsOutcome> {
  const chunks = Array.from(
    { length: Math.ceil(input.results.length / CHUNK) },
    (_, index) => input.results.slice(index * CHUNK, index * CHUNK + CHUNK),
  )

  const runChunk = async (
    index: number,
    outcome: RunResultsOutcome,
  ): Promise<RunResultsOutcome> => {
    const results = chunks.at(index)

    if (!results) return outcome

    const part = await client.rpc<RunResultsOutcome>(
      'record_run_sample_results',
      {
        p_workspace_id: input.workspaceId,
        p_run_id: input.runId,
        p_results: pipelineJsonValueSchema.parse(structuredClone(results)),
      },
    )

    return runChunk(index + 1, {
      linked: outcome.linked + part.linked,
      checks: outcome.checks + part.checks,
      unknown: [...outcome.unknown, ...part.unknown],
    })
  }

  return runChunk(0, { linked: 0, checks: 0, unknown: [] })
}
