import { z } from 'zod'

import type { DataClient } from '#/lib/data-client'
import type { NotebookBlock } from './notebook-data'
import { formatDate as formatCalendarDate } from '#/lib/format-date'

export type GateMode = 'warn' | 'block'

export type GateCondition =
  | {
      kind: 'table_filled'
      blockId: string

      column?: string

      minRows?: number

      label?: string
    }
  | { kind: 'step_done'; blockId: string }
  | { kind: 'part_done'; partId: string }
  | { kind: 'samples_linked'; min?: number }
  | { kind: 'field_set'; field: string; label?: string }
  | { kind: 'date_reached'; date: string }
  | { kind: 'qc_in_control'; seriesId?: string; label?: string }
  | {
      kind: 'plugin_flag'
      extensionKey: string
      flagKey?: string

      label?: string
    }
  | {
      kind: 'plugin_check'
      blockId: string
      extensionKey: string
      checkId: string

      columns: Record<string, string>
      label?: string
    }

export type GateConditionKind = GateCondition['kind']

const gateConditionKindSchema = z.enum([
  'table_filled',
  'step_done',
  'part_done',
  'samples_linked',
  'field_set',
  'date_reached',
  'qc_in_control',
  'plugin_check',
  'plugin_flag',
])

export const GATE_CONDITION_KINDS: readonly GateConditionKind[] =
  gateConditionKindSchema.options

export const MAX_GATE_CONDITIONS = 12

export interface GatePayload {
  label?: string
  mode: GateMode
  conditions: GateCondition[]

  fromTemplate?: boolean

  pending?: boolean
}

export interface GateConditionStatus {
  kind: GateConditionKind
  met: boolean

  soft: boolean

  text: string
  blockId?: string
  partId?: string
}

export interface RecordGate {
  gateId: string
  kind: 'block' | 'part'
  blockId: string | null
  partId: string | null
  partNumber: number | null
  label: string
  mode: GateMode
  met: boolean

  blocking: boolean
  overridden: boolean
  overriddenAt: string | null
  overriddenByUserId: string | null
  overrideReason: string | null
  missing: string[]
  conditions: GateConditionStatus[]
  fromTemplate: boolean
}

interface RecordGateWire {
  gate_id: string
  gate_kind: 'block' | 'part'
  block_id: string | null
  part_id: string | null
  part_number: number | null
  label: string
  mode: GateMode
  met: boolean
  blocking: boolean
  overridden: boolean
  overridden_at: string | null
  overridden_by_user_id: string | null
  override_reason: string | null
  missing?: string[] | null
  conditions?: Array<Partial<GateConditionStatus>> | null
  from_template: boolean
}

export const gateQueryKeys = {
  forRecord: (recordId: string) => ['notebook', 'gates', recordId] as const,
  overrides: (recordId: string) =>
    ['notebook', 'gates', recordId, 'overrides'] as const,
}

export function toRecordGate(row: RecordGateWire): RecordGate {
  return {
    gateId: row.gate_id,
    kind: row.gate_kind,
    blockId: row.block_id,
    partId: row.part_id,
    partNumber: row.part_number,
    label: row.label,
    mode: row.mode,
    met: row.met,
    blocking: row.blocking,
    overridden: row.overridden,
    overriddenAt: row.overridden_at,
    overriddenByUserId: row.overridden_by_user_id,
    overrideReason: row.override_reason,
    missing: row.missing ?? [],
    conditions: (row.conditions ?? []).map((condition) => {
      const status: GateConditionStatus = {
        kind: gateConditionKindSchema.parse(condition.kind),
        met: condition.met === true,
        soft: condition.soft === true,
        text: condition.text ?? '',
      }

      if (condition.blockId) status.blockId = condition.blockId

      if (condition.partId) status.partId = condition.partId

      return status
    }),
    fromTemplate: row.from_template,
  }
}

export function fetchRecordGates(
  client: DataClient,
  recordId: string,
): Promise<RecordGate[]> {
  return client
    .rpc<RecordGateWire[]>('record_gates', { p_record_id: recordId })
    .then((rows) => rows.map(toRecordGate))
}

export interface PartGateInput {
  conditions?: GateCondition[] | null
  mode?: GateMode
  stepsInOrder?: boolean
}

export async function setPartGate(
  client: DataClient,
  partId: string,
  input: PartGateInput,
): Promise<void> {
  await client.rpc('set_part_gate', {
    p_part_id: partId,
    p_conditions: input.conditions?.length ? input.conditions : null,
    p_gate_mode: input.mode ?? null,
    p_steps_in_order: input.stepsInOrder ?? null,
  })
}

export const GATE_REASON_MAX = 2000

export function normaliseGateReason(value: string): string | null {
  const reason = value.trim()

  return reason.length >= 1 && reason.length <= GATE_REASON_MAX ? reason : null
}

export async function overrideGate(
  client: DataClient,
  target: { blockId: string } | { partId: string },
  reason: string,
): Promise<void> {
  const clean = normaliseGateReason(reason)

  if (!clean) throw new Error('Say why you are going on.')

  await client.rpc('override_gate', {
    p_gate_block_id: 'blockId' in target ? target.blockId : null,
    p_gate_part_id: 'partId' in target ? target.partId : null,
    p_reason: clean,
  })
}

export interface GateOverride {
  id: string
  recordId: string
  blockId: string | null
  partId: string | null
  label: string
  missing: string[]
  reason: string
  createdAt: string
  createdByUserId: string | null
}

interface GateOverrideWire {
  id: string
  record_id: string
  block_id: string | null
  part_id: string | null
  label: string
  missing: string[] | null
  reason: string
  created_at: string
  created_by_user_id: string | null
}

export function fetchGateOverrides(
  client: DataClient,
  recordId: string,
): Promise<GateOverride[]> {
  return client
    .list<GateOverrideWire>(
      'gate_overrides',
      `?record_id=eq.${recordId}&order=created_at.asc,id.asc`,
    )
    .then((rows) =>
      rows.map((row) => ({
        id: row.id,
        recordId: row.record_id,
        blockId: row.block_id,
        partId: row.part_id,
        label: row.label,
        missing: row.missing ?? [],
        reason: row.reason,
        createdAt: row.created_at,
        createdByUserId: row.created_by_user_id,
      })),
    )
}

export interface GateBlockLike {
  id: string
  type: string
  partId?: string | null
  order: number

  payload: NotebookBlock['payload']
}

export interface GatePartLike {
  id: string
  number: number
  title: string
  state: 'done' | 'now' | 'later'
  sourcePartId?: string | null
}

export interface GateContext {
  blocks: readonly GateBlockLike[]
  parts: readonly GatePartLike[]
}

export interface MirroredCondition {
  known: boolean
  met: boolean
  soft: boolean
  text: string
}

export function nameList(names: readonly string[]): string {
  if (names.length === 0) return ''

  if (names.length === 1) return names[0]

  if (names.length <= 3)
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

  return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`
}

const unknown: MirroredCondition = {
  known: false,
  met: false,
  soft: false,
  text: '',
}

function tableCondition(
  condition: Extract<GateCondition, { kind: 'table_filled' }>,
  ctx: GateContext,
): MirroredCondition {
  const block = ctx.blocks.find((b) => b.id === condition.blockId)

  if (block?.type !== 'sheet') {
    return {
      known: true,
      met: false,
      soft: false,
      text: 'A table this gate waits on has been removed',
    }
  }

  return unknown
}

function stepCondition(
  condition: Extract<GateCondition, { kind: 'step_done' }>,
  ctx: GateContext,
): MirroredCondition {
  const block = ctx.blocks.find(
    (b) =>
      b.type === 'procedure_step' &&
      (b.id === condition.blockId ||
        b.payload.sourceStepBlockId === condition.blockId),
  )

  if (!block) {
    return {
      known: true,
      met: false,
      soft: false,
      text: 'A step this gate waits on has been removed',
    }
  }

  const met = block.payload.completed === true

  if (met) return { known: true, met, soft: false, text: '' }

  const number = ctx.blocks.filter(
    (s) =>
      s.type === 'procedure_step' &&
      (s.partId ?? null) === (block.partId ?? null) &&
      s.order <= block.order,
  ).length

  const text = z.string().catch('').parse(block.payload.text).slice(0, 40)

  return {
    known: true,
    met,
    soft: false,
    text: `Step ${number} (${text}) isn't done`,
  }
}

function partCondition(
  condition: Extract<GateCondition, { kind: 'part_done' }>,
  ctx: GateContext,
): MirroredCondition {
  const part = ctx.parts.find(
    (p) => p.id === condition.partId || p.sourcePartId === condition.partId,
  )

  if (!part) {
    return {
      known: true,
      met: false,
      soft: false,
      text: 'A part this gate waits on has been removed',
    }
  }

  const met = part.state === 'done'

  return {
    known: true,
    met,
    soft: false,
    text: met ? '' : `Part ${part.number} (${part.title}) isn't done`,
  }
}

function formatDate(iso: string): string {
  return formatCalendarDate(iso, { timeZone: 'UTC' })
}

export function evaluateGateCondition(
  condition: GateCondition,
  ctx: GateContext,
  today: Date = new Date(),
): MirroredCondition {
  switch (condition.kind) {
    case 'table_filled':
      return tableCondition(condition, ctx)
    case 'step_done':
      return stepCondition(condition, ctx)
    case 'part_done':
      return partCondition(condition, ctx)
    case 'date_reached': {
      const todayIso = today.toISOString().slice(0, 10)
      const met = todayIso >= condition.date

      return {
        known: true,
        met,
        soft: true,
        text: met ? '' : `Not before ${formatDate(condition.date)}`,
      }
    }

    default:
      return unknown
  }
}

export function evaluateGateConditions(
  conditions: readonly GateCondition[],
  ctx: GateContext,
  today: Date = new Date(),
): MirroredCondition[] {
  return conditions.map((condition) =>
    evaluateGateCondition(condition, ctx, today),
  )
}

export function liveGate(
  gate: RecordGate,
  conditions: readonly GateCondition[] | null,
  ctx: GateContext,
  today: Date = new Date(),
): RecordGate {
  if (!conditions || conditions.length !== gate.conditions.length) return gate
  const mirrored = evaluateGateConditions(conditions, ctx, today)

  const merged: GateConditionStatus[] = gate.conditions.map((server, i) => {
    const mine = mirrored[i]

    return mine.known
      ? { ...server, met: mine.met, soft: mine.soft, text: mine.text }
      : server
  })

  const met = merged.every((c) => c.met)
  const blocking = merged.some((c) => !c.met && !c.soft)

  return {
    ...gate,
    conditions: merged,
    met,
    blocking: !met && blocking && gate.mode === 'block',
    missing: merged.flatMap((c) => (c.met ? [] : [c.text])),
  }
}

export function isGateClosed(gate: RecordGate): boolean {
  return !gate.met && !gate.overridden
}

export function blocksBehindGates(
  blocks: readonly GateBlockLike[],
  gates: readonly RecordGate[],
): Map<string, RecordGate> {
  const held = new Map<string, RecordGate>()
  const ordered = [...blocks].sort((a, b) => a.order - b.order)
  const closed = gates.filter(isGateClosed)
  const byId = new Map(ordered.map((block) => [block.id, block]))

  for (const gate of closed) {
    if (gate.kind === 'part') {
      for (const block of ordered) {
        if (block.partId === gate.partId && !held.has(block.id)) {
          held.set(block.id, gate)
        }
      }

      continue
    }

    const own = gate.blockId === null ? undefined : byId.get(gate.blockId)

    if (!own) continue

    for (const block of ordered) {
      if (
        block.order > own.order &&
        (block.partId ?? null) === (own.partId ?? null) &&
        block.type !== 'gate' &&
        !held.has(block.id)
      ) {
        held.set(block.id, gate)
      }
    }
  }

  return held
}

export function stepWaitsOnStep(
  blocks: readonly GateBlockLike[],
  stepsInOrderPartIds: ReadonlySet<string>,
): Map<string, number> {
  const waits = new Map<string, number>()
  const byPart = new Map<string, GateBlockLike[]>()

  for (const block of [...blocks].sort((a, b) => a.order - b.order)) {
    if (block.type !== 'procedure_step' || !block.partId) continue

    if (!stepsInOrderPartIds.has(block.partId)) continue
    byPart.set(block.partId, [...(byPart.get(block.partId) ?? []), block])
  }

  for (const steps of byPart.values()) {
    const firstOpen = steps.findIndex((s) => s.payload.completed !== true)

    if (firstOpen < 0) continue
    steps.forEach((step, index) => {
      if (index > firstOpen && step.payload.completed !== true) {
        waits.set(step.id, firstOpen + 1)
      }
    })
  }

  return waits
}

const storedCondition = z.looseObject({ kind: gateConditionKindSchema })

export function gateConditionsOf(
  payload: GateBlockLike['payload'],
): GateCondition[] {
  const conditions = z.array(z.unknown()).safeParse(payload.conditions)

  return conditions.success && conditions.data.every(isCondition)
    ? conditions.data
    : []
}

export function gateModeOf(payload: GateBlockLike['payload']): GateMode {
  return payload.mode === 'block' ? 'block' : 'warn'
}

function isCondition(value: z.input<z.ZodUnknown>): value is GateCondition {
  return storedCondition.safeParse(value).success
}

const REFUSAL_WORDS: ReadonlyArray<
  readonly [RegExp, 'SB150' | 'SB151' | 'SB152']
> = [
  [/^Part \d+ is not open yet/, 'SB150'],
  [/^This is behind a gate/, 'SB150'],
  [/^Steps in this part are done in order/, 'SB151'],
  [/^This gate comes from the template/, 'SB152'],
]

const gateRefusalBody = z.looseObject({
  code: z.string().optional().catch(undefined),
  message: z.string().optional().catch(undefined),
})

export interface GateRefusal {
  code: 'SB150' | 'SB151' | 'SB152'
  message: string
}

export function gateRefusal(error: z.input<z.ZodUnknown>): GateRefusal | null {
  const refusal = gateRefusalBody.safeParse(error)

  if (!refusal.success) return null
  const text = refusal.data.message ?? ''

  if (
    refusal.data.code === 'SB150' ||
    refusal.data.code === 'SB151' ||
    refusal.data.code === 'SB152'
  ) {
    return { code: refusal.data.code, message: text }
  }

  for (const [pattern, known] of REFUSAL_WORDS) {
    if (pattern.test(text)) return { code: known, message: text }
  }

  return null
}
