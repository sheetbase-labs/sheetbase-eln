import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { createDataClient } from './data-client'
import { adminQueryKeys, fetchWorkspaceSettings } from './workspace-admin'
import type { InstrumentGateMode } from './workspace-admin'

const dataClient = createDataClient()

export const INSTRUMENT_GATE_MODES: readonly InstrumentGateMode[] = [
  'off',
  'warn',
  'block',
]

export function useInstrumentGateMode(
  workspaceId: string | undefined,
): InstrumentGateMode {
  const settings = useQuery({
    queryKey: adminQueryKeys.settings(workspaceId ?? ''),
    queryFn: () => fetchWorkspaceSettings(dataClient, workspaceId ?? ''),
    enabled: Boolean(workspaceId),
  })

  return settings.data?.instrumentGateMode ?? 'warn'
}

export async function setInstrumentGateMode(
  workspaceId: string,
  mode: InstrumentGateMode,
): Promise<void> {
  await dataClient.rpc('set_instrument_gate_mode', {
    p_workspace_id: workspaceId,
    p_mode: mode,
  })
}

export type InstrumentFinding =
  'retired' | 'unqualified' | 'calibration_overdue'

export interface StoredRunOutcome {
  instrumentWarnings?: unknown
}

const storedRunOutcomeSchema = z.object({
  instrumentWarnings: z.array(z.unknown()).optional(),
})

export function instrumentWarningsOf(
  outcome: StoredRunOutcome | string | null,
): InstrumentFinding[] {
  const parsed = storedRunOutcomeSchema.safeParse(outcome)

  if (!parsed.success) return []

  return (parsed.data.instrumentWarnings ?? []).filter(
    (finding): finding is InstrumentFinding =>
      finding === 'retired' ||
      finding === 'unqualified' ||
      finding === 'calibration_overdue',
  )
}
