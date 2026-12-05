import type { DataClient } from '#/lib/data-client'

export interface PlateStepRow {
  block_id: string
  step_number: number | null
  step_text: string | null
  status: 'done' | 'in_progress' | 'not_started'
  is_current: boolean
  result_count: number
}

export function recordSteps(
  client: DataClient,
  recordId: string,
): Promise<PlateStepRow[]> {
  return client.rpc<PlateStepRow[]>('record_steps', { p_record_id: recordId })
}

const PLATE_WORD = /\bplates?\b/i

export function suggestPlateStep(
  steps: readonly PlateStepRow[],
): PlateStepRow | null {
  const open = steps.filter((step) => step.status !== 'done')

  return open.find((step) => PLATE_WORD.test(step.step_text ?? '')) ?? null
}

export function expectedPlateCount(text: string | null): number | null {
  if (!text) return null
  const range = /\bplates?\s+(\d+)\s*(?:–|—|-|to)\s*(\d+)/i.exec(text)

  if (range) {
    const count = Number(range[2]) - Number(range[1]) + 1

    return count >= 1 && count <= 384 ? count : null
  }

  const counted = /\b(\d+)\s+plates\b/i.exec(text)

  if (counted) {
    const count = Number(counted[1])

    return count >= 1 && count <= 384 ? count : null
  }

  return PLATE_WORD.test(text) ? 1 : null
}
