import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'

import { PipelinePythonError } from '../../pipeline-python.server'
import type {
  PythonTransformInput,
  PythonTransformResult,
} from '../../pipeline-python.server'
import { pythonResultRowsSchema } from '../../pipelines/python'

// CI's API job keeps pandas in its own environment and names it here.
const python = process.env.PIPELINE_ACCEPTANCE_PYTHON ?? 'python3'

const root = path.resolve(__dirname, '../../../..')
const worker = path.join(root, 'docker/pipeline-python/worker.py')

export const pluginExamplesDir = path.join(root, 'sdks/plugin-python/examples')

export const pythonAvailable = (() => {
  const probe = spawnSync(python, ['-c', 'import pandas, numpy'])

  return probe.status === 0
})()

export async function localPython(
  input: PythonTransformInput,
): Promise<PythonTransformResult> {
  const run = spawnSync(python, ['-I', worker], {
    input: JSON.stringify({
      statement: input.statement,
      inputs: input.inputs,
      parameters: input.parameters,
      contract: input.contract,
      requirements: input.requirements,
    }),
    encoding: 'utf8',
    timeout: 30_000,
  })

  const result = z
    .object({
      rows: pythonResultRowsSchema.optional(),
      logs: z.array(z.string()).optional(),
      error: z.string().optional(),
    })
    .parse(JSON.parse(run.stdout))

  if (run.status !== 0 || result.error)
    throw new PipelinePythonError(
      result.error ?? 'Python failed.',
      'transform_failed',
    )

  return {
    rows: result.rows ?? [],
    logs: result.logs ?? [],
    runtime: 'local',
  }
}

export function readExample(name: string) {
  const base = path.join(pluginExamplesDir, name)
  const files: Record<string, string> = {}

  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry)

      if (entry === '__pycache__' || entry === 'node_modules') continue

      if (statSync(full).isDirectory()) walk(full)
      else {
        const rel = path.relative(base, full).split(path.sep).join('/')
        const top = rel.split('/')[0]

        if (
          top === 'python' ||
          top === 'ui' ||
          /^(plugin\.json|README\.md|LICENSE(\.md|\.txt)?)$/.test(rel)
        )
          files[rel] = readFileSync(full, 'utf8')
      }
    }
  }

  walk(base)

  return files
}
