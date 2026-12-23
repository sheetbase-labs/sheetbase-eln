import { useQuery } from '@tanstack/react-query'

import type { DataClient } from './data-client'
import { LAB_UNITS, setWorkspaceUnits } from './lab-units'

export interface WorkspaceUnit {
  id: string
  symbol: string
  aliases: string[]
  dimension: string
  factor: number
  divisor: number
  ucum: string | null
}

export interface WorkspaceUnitInput {
  symbol: string
  dimension: string
  factor: string
  aliases: string
  ucum: string
}

export const EMPTY_UNIT_INPUT: WorkspaceUnitInput = {
  symbol: '',
  dimension: '',
  factor: '1',
  aliases: '',
  ucum: '',
}

export const workspaceUnitKeys = {
  all: (workspaceId: string) => ['workspace-units', workspaceId] as const,
}

export async function fetchWorkspaceUnits(
  client: DataClient,
): Promise<WorkspaceUnit[]> {
  return client.list<WorkspaceUnit>(
    'workspace_units',
    '?select=id,symbol,aliases,dimension,factor,divisor,ucum&order=dimension.asc,symbol.asc&limit=1000',
  )
}

// Loads the workspace's own units into the converter once per workspace.
export function useWorkspaceUnits(
  client: DataClient,
  workspaceId: string | null,
): void {
  useQuery({
    queryKey: workspaceUnitKeys.all(workspaceId ?? ''),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
    queryFn: async () => {
      const units = await fetchWorkspaceUnits(client)

      setWorkspaceUnits(
        units.map((unit) => ({
          symbol: unit.symbol,
          aliases: unit.aliases,
          dimension: unit.dimension,
          factor: Number(unit.factor),
          divisor: Number(unit.divisor),
          preOffset: 0,
        })),
      )

      return units
    },
  })
}

// The kinds of unit already known, for suggestions.
export function knownDimensions(units: readonly WorkspaceUnit[]): string[] {
  return [
    ...new Set([
      ...LAB_UNITS.map((unit) => unit.dimension),
      ...units.map((unit) => unit.dimension),
    ]),
  ].sort()
}

// The unit a kind is measured against (the built-in one with factor 1), if any.
export function baseUnitOf(
  dimension: string,
  units: readonly WorkspaceUnit[],
): string | null {
  const wanted = dimension.trim().toLowerCase()

  const builtIn = LAB_UNITS.find(
    (unit) =>
      unit.dimension.toLowerCase() === wanted &&
      unit.factor === 1 &&
      unit.divisor === 1 &&
      unit.preOffset === 0,
  )

  if (builtIn) return builtIn.symbol

  return (
    units.find(
      (unit) =>
        unit.dimension.toLowerCase() === wanted &&
        Number(unit.factor) === 1 &&
        Number(unit.divisor) === 1,
    )?.symbol ?? null
  )
}

export const inputFromUnit = (unit: WorkspaceUnit): WorkspaceUnitInput => ({
  symbol: unit.symbol,
  dimension: unit.dimension,
  factor: String(Number(unit.factor) / Number(unit.divisor)),
  aliases: unit.aliases.join(', '),
  ucum: unit.ucum ?? '',
})

export const splitAliases = (text: string): string[] =>
  text
    .split(',')
    .map((alias) => alias.trim())
    .filter(Boolean)

export function validateUnitInput(input: WorkspaceUnitInput): string | null {
  if (!input.symbol.trim()) return 'symbol'

  if (!input.dimension.trim()) return 'dimension'

  const factor = Number(input.factor)

  if (!Number.isFinite(factor) || factor <= 0) return 'factor'

  if (/\s/.test(input.ucum.trim())) return 'ucum'

  return null
}

export async function saveWorkspaceUnit(
  client: DataClient,
  existing: WorkspaceUnit | null,
  input: WorkspaceUnitInput,
): Promise<void> {
  const aliases = splitAliases(input.aliases)

  if (existing) {
    await client.rpc('update_workspace_unit', {
      p_unit_id: existing.id,
      p_symbol: input.symbol.trim(),
      p_dimension: input.dimension.trim(),
      p_factor: Number(input.factor),
      p_divisor: 1,
      p_aliases: aliases,
      p_ucum: input.ucum.trim(),
    })

    return
  }

  await client.rpc('create_workspace_unit', {
    p_symbol: input.symbol.trim(),
    p_dimension: input.dimension.trim(),
    p_factor: Number(input.factor),
    p_aliases: aliases,
    p_ucum: input.ucum.trim() || null,
  })
}

export async function deleteWorkspaceUnit(
  client: DataClient,
  unit: WorkspaceUnit,
): Promise<void> {
  await client.rpc('delete_workspace_unit', { p_unit_id: unit.id })
}
