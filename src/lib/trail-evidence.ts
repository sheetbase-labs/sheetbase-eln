import type { DataClient } from './data-client'
import { pipelineJsonValueSchema } from './pipelines/types'
import type { TrailStep } from './workspace-state'
import { now as appNow } from '#/lib/clock'
import { toJson } from '#/lib/json'

export interface TrailEvidenceStep {
  href: string
  title: string
  identifier?: string
  at: string
}

export interface TrailEvidenceRow {
  id: string
  record_id: string
  steps: TrailEvidenceStep[]
  note: string | null
  saved_by_user_id: string | null
  created_at: string
}

export function trailEvidenceSteps(
  trail: TrailStep[],
  current: { href: string; title: string; identifier?: string },
  now = appNow(),
): TrailEvidenceStep[] {
  const stamp = now.toISOString()

  const visited: TrailEvidenceStep[] = [
    ...trail.map((step) => ({ ...step, at: step.leftAt ?? stamp })),
    { ...current, at: stamp },
  ]

  const kept: TrailEvidenceStep[] = []

  for (const step of visited) {
    if (!/^\/[^/]/.test(step.href)) continue

    const evidence: TrailEvidenceStep = {
      href: step.href.slice(0, 500),
      title: (step.title || step.href).slice(0, 200),
      at: step.at,
    }

    if (step.identifier) evidence.identifier = step.identifier

    kept.push(evidence)
  }

  return kept.slice(-200)
}

export async function saveTrailEvidence(
  client: DataClient,
  input: { recordId: string; steps: TrailEvidenceStep[]; note?: string },
): Promise<TrailEvidenceRow> {
  return client.rpc<TrailEvidenceRow>('save_trail_evidence', {
    p_record_id: input.recordId,
    p_steps: pipelineJsonValueSchema.parse(toJson(input.steps)),
    p_note: input.note ?? null,
  })
}

export function listTrailEvidence(
  client: DataClient,
  recordId: string,
): Promise<TrailEvidenceRow[]> {
  return client.list<TrailEvidenceRow>(
    'trail_evidence',
    `?record_id=eq.${encodeURIComponent(recordId)}&order=created_at.desc&select=id,record_id,steps,note,saved_by_user_id,created_at`,
  )
}
