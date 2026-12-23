// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

import {
  frozenFitDefinition,
  frozenFitEvidence,
} from '#/components/review/frozen-fit-fixture'
import { handleRevisionAnalysisResults } from './revision-analysis-results.server'
import type {
  FrozenRevisionForAnalysis,
  RevisionAnalysisResultsDeps,
} from './revision-analysis-results.server'
import type { AnalysisResultToRecord } from './frozen-sheet-analysis'

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test'
  process.env.FORMULA_DATABASE_URL =
    'postgresql://test:test@localhost:5432/test'
  process.env.BETTER_AUTH_SECRET = 'test-secret-at-least-thirty-two-characters'
  process.env.PGRST_JWT_SECRET = 'test-jwt-secret-at-least-thirty-two-chars'
})

const REVISION = '0f170000-0000-4000-8000-000000000003'

const block = {
  id: 'block-1',
  type: 'analysis',
  payload: { definitionSnapshot: frozenFitDefinition },
}

function rig(frozen: FrozenRevisionForAnalysis | null, signedIn = true) {
  const recorded: AnalysisResultToRecord[][] = []

  const deps: RevisionAnalysisResultsDeps = {
    getSession: async () => (signedIn ? { user: { id: 'user-1' } } : null),
    load: async () => frozen,
    record: async (_actor, _revision, results) => {
      recorded.push(results)

      return results.length
    },
  }

  async function post(body: { revisionId: string }) {
    return handleRevisionAnalysisResults(
      new Request('http://localhost/api/revision-analysis-results', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
      deps,
    )
  }

  return { post, recorded }
}

describe('recording the numbers of a frozen revision', () => {
  it('works the fit out on the server and records it', async () => {
    const { post, recorded } = rig({
      blocks: [block],
      evidence: frozenFitEvidence,
      recordedBlockIds: [],
    })

    const response = await post({ revisionId: REVISION })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ recorded: 1 })
    expect(recorded[0][0]).toMatchObject({
      blockId: 'block-1',
      status: 'computed',
      engineVersion: 'method 1, curve fit 1',
    })
    expect(JSON.stringify(recorded[0][0])).toContain('212.68')
  })

  it('leaves numbers already recorded alone', async () => {
    const { post, recorded } = rig({
      blocks: [block],
      evidence: frozenFitEvidence,
      recordedBlockIds: ['block-1'],
    })

    expect(await (await post({ revisionId: REVISION })).json()).toEqual({
      recorded: 0,
    })
    expect(recorded).toEqual([])
  })

  it('records a failure with its reason when the sheet was not frozen', async () => {
    const { post, recorded } = rig({
      blocks: [block],
      evidence: [],
      recordedBlockIds: [],
    })

    await post({ revisionId: REVISION })

    expect(recorded[0][0]).toMatchObject({
      status: 'failed',
      error: 'The frozen sheet is not available for this fit.',
    })
  })

  it('needs a signed-in person and a revision they can see', async () => {
    expect((await rig(null, false).post({ revisionId: REVISION })).status).toBe(
      401,
    )
    expect((await rig(null).post({ revisionId: REVISION })).status).toBe(404)
    expect((await rig(null).post({ revisionId: 'nope' })).status).toBe(400)
  })
})
