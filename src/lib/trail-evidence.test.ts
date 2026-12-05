import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { createDataClient } from './data-client'
import { saveTrailEvidence, trailEvidenceSteps } from './trail-evidence'

describe('trailEvidenceSteps', () => {
  const now = new Date('2026-10-26T10:00:00Z')

  it('lists the pages visited, oldest first, ending at the current page', () => {
    const steps = trailEvidenceSteps(
      [
        {
          href: '/datasets',
          title: 'Datasets',
          leftAt: '2026-10-26T09:30:00.000Z',
        },
      ],
      { href: '/datasets/DS-0311', title: 'DS-0311', identifier: 'DS-0311' },
      now,
    )

    expect(steps).toEqual([
      { href: '/datasets', title: 'Datasets', at: '2026-10-26T09:30:00.000Z' },
      {
        href: '/datasets/DS-0311',
        title: 'DS-0311',
        identifier: 'DS-0311',
        at: '2026-10-26T10:00:00.000Z',
      },
    ])
  })

  it('drops an address outside the app', () => {
    const steps = trailEvidenceSteps(
      [{ href: 'https://elsewhere.example', title: 'x' }],
      { href: '/experiments', title: 'Experiments' },
      now,
    )

    expect(steps.map((step) => step.href)).toEqual(['/experiments'])
  })
})

describe('saveTrailEvidence', () => {
  it('calls the single server procedure', async () => {
    const calls: Array<{ url: string; body: string }> = []

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : input.toString()

      calls.push({ url, body: z.string().safeParse(init?.body).data ?? '' })

      return Response.json({ id: 't1' })
    }

    await saveTrailEvidence(createDataClient(fetchImpl), {
      recordId: 'r1',
      steps: [{ href: '/a', title: 'A', at: '2026-10-26T10:00:00Z' }],
      note: 'why',
    })

    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toContain('/rpc/save_trail_evidence')
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({
      p_record_id: 'r1',
      p_steps: [{ href: '/a', title: 'A', at: '2026-10-26T10:00:00Z' }],
      p_note: 'why',
    })
  })
})
