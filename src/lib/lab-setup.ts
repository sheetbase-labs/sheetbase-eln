import { z } from 'zod'

import type { DataClient } from '#/lib/data-client'
import type { JsonValue } from '#/lib/workspace-admin'
import { t } from '#/copy'

const preferencesSchema = z.object({
  labSetupSkipped: z.record(z.string(), z.boolean()).optional(),
})

export const STARTER_TABLE_KEYS = [
  'plate_reader',
  'qpcr',
  'chromatography',
  'cell_counts',
  'general',
] as const

export type StarterTableKey = (typeof STARTER_TABLE_KEYS)[number]

export function starterTableLabel(key: StarterTableKey): string {
  return t(`settings.labSetup.${key}`)
}

export async function completeWorkspaceSetup(
  client: DataClient,
  input: {
    workspaceId: string
    name: string
    timeZone: string
    starterKeys: readonly StarterTableKey[]
  },
): Promise<{ installed: string[] }> {
  return client.rpc('complete_workspace_setup', {
    p_workspace_id: input.workspaceId,
    p_name: input.name.trim(),
    p_timezone: input.timeZone,
    p_starter_keys: [...input.starterKeys],
  })
}

export async function installStarterTables(
  client: DataClient,
  workspaceId: string,
  keys: readonly StarterTableKey[] = STARTER_TABLE_KEYS,
): Promise<string[]> {
  return client.rpc('install_starter_structures', {
    p_workspace_id: workspaceId,
    p_keys: [...keys],
  })
}

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/London'
  } catch {
    return 'Europe/London'
  }
}

export function timeZoneChoices(first: readonly string[]): string[] {
  let all: string[] = []

  try {
    all = Intl.supportedValuesOf('timeZone')
  } catch {
    all = ['Europe/London', 'UTC']
  }

  return [...new Set([...first, ...all])]
}

const dismissedKey = (workspaceId: string) =>
  `sheetbase.lab-setup.skipped.${workspaceId}`

export function setupWasSkipped(workspaceId: string): boolean {
  try {
    return window.localStorage.getItem(dismissedKey(workspaceId)) === '1'
  } catch {
    return false
  }
}

export function rememberSetupSkipped(workspaceId: string): void {
  try {
    window.localStorage.setItem(dismissedKey(workspaceId), '1')
  } catch {
    // The dialog still closes for this visit.
  }
}

export async function fetchLabSetupSkipped(
  client: DataClient,
  workspaceId: string,
): Promise<boolean> {
  const rows = await client.list<{ preferences: JsonValue }>(
    'user_preferences',
    '?select=preferences&limit=1',
  )

  const skipped = preferencesSchema.safeParse(rows[0]?.preferences).data
    ?.labSetupSkipped

  return skipped?.[workspaceId] === true
}

export async function skipLabSetup(
  client: DataClient,
  workspaceId: string,
): Promise<void> {
  await client.rpc('skip_lab_setup', { p_workspace_id: workspaceId })
}
