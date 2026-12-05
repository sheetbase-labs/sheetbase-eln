import { z } from 'zod'

import type { DataClient } from '#/lib/data-client'
import { defaultAssayConfig, normaliseAssayConfig } from '#/lib/plate-assay'
import type {
  AssayMethod,
  AssayWell,
  PlateAssayConfig,
} from '#/lib/plate-assay'
import { createPlateDesign } from '#/lib/plate-designer'
import type { PlateFormat } from '#/lib/plate-map'
import { pipelineJsonValueSchema } from '#/lib/pipelines/types'

export const assayDesignKeys = {
  all: ['assay-designs'] as const,
}

export interface AssaySetup {
  config: PlateAssayConfig

  negativeColumns: string

  positiveColumns: string
}

export interface AssayDesign {
  id: string
  name: string
  setup: AssaySetup | null
}

interface AssayDesignWire {
  id: string
  name: string
  assay_setup: unknown
}

const setupWire = z.object({
  config: z.json(),
  negativeColumns: z.string().catch(''),
  positiveColumns: z.string().catch(''),
})

export function readAssaySetup<Value>(raw: Value): AssaySetup | null {
  const parsed = setupWire.safeParse(raw)

  if (!parsed.success) return null

  return {
    config: normaliseAssayConfig(parsed.data.config),
    negativeColumns: parsed.data.negativeColumns,
    positiveColumns: parsed.data.positiveColumns,
  }
}

export async function fetchAssayDesigns(
  client: DataClient,
): Promise<AssayDesign[]> {
  const rows = await client.list<AssayDesignWire>(
    'plate_designs',
    '?select=id,name,assay_setup&status=neq.archived&order=name.asc&limit=500',
  )

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    setup: readAssaySetup(row.assay_setup),
  }))
}

export async function saveAssaySetup(
  client: DataClient,
  input: { designId: string; setup: AssaySetup; runId?: string | null },
): Promise<void> {
  await client.rpc<unknown>('save_plate_design_assay_setup', {
    p_design_id: input.designId,
    p_setup: pipelineJsonValueSchema.parse({
      config: input.setup.config,
      negativeColumns: input.setup.negativeColumns,
      positiveColumns: input.setup.positiveColumns,
    }),
    p_plate_run_id: input.runId ?? null,
  })
}

export async function createAssayDesign(
  client: DataClient,
  input: {
    workspaceId: string
    name: string
    format: PlateFormat
    setup: AssaySetup
    runId?: string | null
  },
): Promise<string> {
  const design = await createPlateDesign(client, {
    workspaceId: input.workspaceId,
    name: input.name.trim(),
    format: input.format,
  })

  await saveAssaySetup(client, {
    designId: design.id,
    setup: input.setup,
    runId: input.runId,
  })

  return design.id
}

export function writeColumnList(columns: readonly number[]): string {
  const sorted = [...new Set(columns)].sort((a, b) => a - b)
  const parts: string[] = []

  for (let i = 0; i < sorted.length;) {
    let end = i

    while (end + 1 < sorted.length && sorted[end + 1] === sorted[end] + 1) end++
    parts.push(end > i ? `${sorted[i]}-${sorted[end]}` : String(sorted[i]))
    i = end + 1
  }

  return parts.join(', ')
}

export interface ControlColumnLists {
  negative: string
  positive: string
}

export function controlColumnsOfWells(
  wells: readonly AssayWell[],
): ControlColumnLists {
  const byColumn = new Map<number, AssayWell[]>()

  for (const well of wells) {
    const column = Number(/\d+$/.exec(well.wellCode)?.[0])

    if (!Number.isFinite(column)) continue
    byColumn.set(column, [...(byColumn.get(column) ?? []), well])
  }

  const wholly = (role: AssayWell['role']): number[] =>
    [...byColumn.entries()].flatMap(([column, inColumn]) =>
      inColumn.every((well) => well.role === role) ? [column] : [],
    )

  return {
    negative: writeColumnList(wholly('negative_control')),
    positive: writeColumnList(wholly('positive_control')),
  }
}

export function sameAssayConfig(
  a: PlateAssayConfig,
  b: PlateAssayConfig,
): boolean {
  return (
    JSON.stringify(normaliseAssayConfig(a)) ===
    JSON.stringify(normaliseAssayConfig(b))
  )
}

export type RememberRequest =
  | { kind: 'design'; designId: string; name: string }
  | { kind: 'new'; name: string }
  | null

export interface AssayChoiceInput {
  designs: readonly AssayDesign[]

  chosen: string | null

  lastDesignId: string
  negativeEdit: string | null
  positiveEdit: string | null
  rememberChoice: boolean | null
  newName: string

  guess: { negative: string; positive: string } | null

  methodEdit?: AssayMethod | null

  dilutionEdit?: number | null
}

export function resolveAssayChoice(input: AssayChoiceInput) {
  const designId = input.chosen ?? input.lastDesignId
  const design = input.designs.find((d) => d.id === designId) ?? null
  const setup = design?.setup ?? null
  const guess = setup === null ? input.guess : null

  const negative =
    input.negativeEdit ?? setup?.negativeColumns ?? guess?.negative ?? ''

  const positive =
    input.positiveEdit ?? setup?.positiveColumns ?? guess?.positive ?? ''

  const guessed =
    guess !== null && input.negativeEdit === null && input.positiveEdit === null

  const remembered: PlateAssayConfig = setup?.config ?? defaultAssayConfig()
  const method = input.methodEdit ?? remembered.method
  const dilutionFactor = input.dilutionEdit ?? remembered.dilutionFactor
  const config: PlateAssayConfig = { ...remembered, method, dilutionFactor }

  const settingsChanged =
    method !== remembered.method || dilutionFactor !== remembered.dilutionFactor

  const hasControls =
    negative.trim() !== '' || positive.trim() !== '' || method === 'quantify'

  const controlsChanged = setup
    ? negative !== setup.negativeColumns ||
      positive !== setup.positiveColumns ||
      settingsChanged
    : false

  const canRememberOnDesign =
    design !== null && hasControls && (setup === null || controlsChanged)

  const rememberOnDesign = input.rememberChoice ?? setup === null

  const request: RememberRequest = canRememberOnDesign
    ? rememberOnDesign
      ? { kind: 'design', designId: design.id, name: design.name }
      : null
    : design === null && hasControls && input.newName.trim() !== ''
      ? { kind: 'new', name: input.newName.trim() }
      : null

  return {
    designId,
    design,
    setup,
    config,
    method,
    dilutionFactor,
    negative,
    positive,

    guessed,
    hasControls,
    takenFromLastPlate:
      input.chosen === null && input.lastDesignId !== '' && design !== null,
    canRememberOnDesign,
    rememberOnDesign,
    request,
  }
}
