import { z } from 'zod'

export type StepStatus = 'done' | 'in_progress' | 'not_started'

export interface StepBlockLike {
  id: string
  type?: string

  partId?: string | null

  payload: unknown
}

export interface StepPartsLike {
  id: string
  number: number
  state: 'done' | 'now' | 'later'
}

export interface StepProgress {
  blockId: string

  index: number
  stepNumber: number | null

  partId: string | null
  partNumber: number | null
  partStepIndex: number | null
  partStepCount: number | null
  text: string
  status: StepStatus
  current: boolean
  note: string | null
  results: number

  plates: number
  completedAt: string | null
  completedByUserId: string | null
  durationSeconds: number | null
  instrumentId: string | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const textMember = z.string().catch('')

const numberMember = z.number().nullable().catch(null)

const booleanMember = z.boolean().catch(false)

const payloadMembers = z.record(z.string(), z.unknown()).catch({})

export function stepProgress(
  blocks: readonly StepBlockLike[],
  timerBlockIds: ReadonlySet<string> = new Set(),
  parts: readonly StepPartsLike[] = [],
): StepProgress[] {
  const partById = new Map(parts.map((part) => [part.id, part]))
  const currentPartId = parts.find((part) => part.state === 'now')?.id ?? null
  const inPart = new Map<string, number>()

  for (const block of blocks) {
    if (block.type === 'procedure_step' && block.partId) {
      inPart.set(block.partId, (inPart.get(block.partId) ?? 0) + 1)
    }
  }

  const placed = new Map<string, number>()
  const results = new Map<string, number>()
  const plates = new Map<string, number>()

  for (const block of blocks) {
    if (block.type !== 'metric' && block.type !== 'plate_run') continue

    const step = textMember.parse(
      payloadMembers.parse(block.payload).stepBlockId,
    )

    if (step) results.set(step, (results.get(step) ?? 0) + 1)

    if (step && block.type === 'plate_run')
      plates.set(step, (plates.get(step) ?? 0) + 1)
  }

  const steps: StepProgress[] = []
  let currentTaken = false

  for (const block of blocks) {
    if (block.type !== 'procedure_step') continue
    const payload = payloadMembers.parse(block.payload)
    const label = textMember.parse(payload.text).trim()

    if (!label) continue

    const partId =
      block.partId && partById.has(block.partId) ? block.partId : null

    if (partId) placed.set(partId, (placed.get(partId) ?? 0) + 1)
    const done = booleanMember.parse(payload.completed)
    const note = textMember.parse(payload.note).trim() || null
    const resultCount = results.get(block.id) ?? 0

    const inCurrentPart = parts.length === 0 || partId === currentPartId
    const current = !done && !currentTaken && inCurrentPart

    // A note alone starts only the step whose turn it is: on a later step it is
    // a reminder written ahead ("Reviewer Mei L."), not work done.
    const started =
      resultCount > 0 ||
      timerBlockIds.has(block.id) ||
      (current && note !== null)

    const status: StepStatus = done
      ? 'done'
      : started
        ? 'in_progress'
        : 'not_started'

    if (current) currentTaken = true
    const instrumentId = textMember.parse(payload.instrumentId)

    steps.push({
      blockId: block.id,
      index: steps.length + 1,
      stepNumber: numberMember.parse(payload.stepNumber),
      partId,
      partNumber: partId ? partById.get(partId)!.number : null,
      partStepIndex: partId ? (placed.get(partId) ?? null) : null,
      partStepCount: partId ? (inPart.get(partId) ?? null) : null,
      text: label,
      status,
      current,
      note,
      results: resultCount,
      plates: plates.get(block.id) ?? 0,
      completedAt: done ? textMember.parse(payload.completedAt) || null : null,
      completedByUserId: done
        ? textMember.parse(payload.completedByUserId) || null
        : null,
      durationSeconds: numberMember.parse(payload.durationSeconds),
      instrumentId: UUID.test(instrumentId) ? instrumentId : null,
    })
  }

  return steps
}

export function currentStep(
  steps: readonly StepProgress[],
): StepProgress | null {
  return steps.find((step) => step.current) ?? null
}

export function instrumentNamedBy<
  T extends { id: string; name: string; displayId?: string | null },
>(stepText: string, instruments: readonly T[]): T | null {
  const haystack = stepText.toLowerCase()

  const hits = instruments.filter((instrument) => {
    const name = instrument.name.trim().toLowerCase()
    const number = (instrument.displayId ?? '').trim().toLowerCase()

    return (
      (name.length >= 4 && haystack.includes(name)) ||
      (number.length >= 4 && haystack.includes(number))
    )
  })

  return hits.length === 1 ? hits[0] : null
}

/** The number a person reads beside the step. */
export function stepNumberOf(step: StepProgress): string {
  return String(step.partStepIndex ?? step.stepNumber ?? step.index)
}
