import { z } from 'zod'

import type { DataClient } from '../../data-client'
import { REMOTE_CONNECTION_RE } from './settings'

export type RemoteQueueOption = {
  name: string
  maxMinutes?: number
}

export interface RemoteConnectionOption {
  id: string
  key: string
  name: string
  status: string
  baseUrl: string
  user: string
  callbackUrl: string

  secrets: string[]
  queues: RemoteQueueOption[]
}

export type HpcSettings = {
  scheduler: 'slurm'
  user: string
  queues: Array<{ name: string; maxMinutes?: number }>
  callbackUrl?: string | undefined
}

export interface LakehouseSettings {
  enabled: boolean

  lakeEnabled: boolean
  tableCount: number
}

export interface LakeTableOption {
  name: string
  rows: number
}

const connectionRow = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  status: z.string(),
  base_url: z.string(),
  secret_names: z.array(z.string()).catch([]),
  settings: z.unknown(),
})

const hpcSettings = z.object({
  user: z.string().catch(''),
  callbackUrl: z.string().catch(''),
  queues: z
    .array(
      z.object({
        name: z.string(),
        maxMinutes: z.number().int().positive().optional(),
      }),
    )
    .catch([]),
})

export const remoteKeys = {
  connections: ['pipelines', 'remote-connections'] as const,
  lakehouse: ['pipelines', 'lakehouse-settings'] as const,
  tables: ['pipelines', 'lake-tables'] as const,
}

export async function fetchRemoteConnections(
  client: DataClient,
): Promise<RemoteConnectionOption[]> {
  const rows = await client.list<unknown>(
    'pipeline_connections',
    '?select=id,key,name,status,base_url,secret_names,settings&kind=eq.hpc&order=name.asc',
  )

  return rows.flatMap((row) => {
    const parsed = connectionRow.safeParse(row)

    if (!parsed.success || !REMOTE_CONNECTION_RE.test(parsed.data.key))
      return []
    const settings = hpcSettings.safeParse(parsed.data.settings)

    if (!settings.success) return []

    return [
      {
        id: parsed.data.id,
        key: parsed.data.key,
        name: parsed.data.name,
        status: parsed.data.status,
        baseUrl: parsed.data.base_url,
        user: settings.data.user,
        callbackUrl: settings.data.callbackUrl,
        secrets: parsed.data.secret_names,
        queues: settings.data.queues,
      },
    ]
  })
}

export function fetchLakehouseSettings(
  client: DataClient,
  workspaceId: string,
): Promise<LakehouseSettings> {
  return client.rpc<LakehouseSettings>('pipeline_lakehouse_settings', {
    p_workspace_id: workspaceId,
  })
}

export function setLakehouseSql(
  client: DataClient,
  workspaceId: string,
  enabled: boolean,
): Promise<LakehouseSettings> {
  return client.rpc<LakehouseSettings>('set_pipeline_lakehouse_sql', {
    p_workspace_id: workspaceId,
    p_enabled: enabled,
  })
}

const tableRow = z.object({
  table_name: z.string(),
  row_count: z.number().nullable().catch(null),
})

export async function fetchLakeTableOptions(
  client: DataClient,
): Promise<LakeTableOption[]> {
  const rows = await client.list<unknown>(
    'lake_tables',
    '?select=table_name,row_count&status=eq.ready&order=table_name.asc',
  )

  return rows.flatMap((row) => {
    const parsed = tableRow.safeParse(row)

    return parsed.success
      ? [{ name: parsed.data.table_name, rows: parsed.data.row_count ?? 0 }]
      : []
  })
}

export interface RunRemoteJob {
  id: string
  step_name: string
  connection_key: string
  queue: string
  external_job_id: string | null
  state: 'submitted' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  reason: string | null
  message: string | null
  limit_minutes: number
  deadline_at: string
  result_rows: number | null
  submitted_at: string
  finished_at: string | null
}

const runJobFields =
  'id,step_name,connection_key,queue,external_job_id,state,reason,message,limit_minutes,deadline_at,result_rows,submitted_at,finished_at'

export function fetchRunRemoteJobs(
  client: DataClient,
  runId: string,
): Promise<RunRemoteJob[]> {
  return client.list<RunRemoteJob>(
    'pipeline_remote_jobs',
    `?select=${runJobFields}&run_id=eq.${encodeURIComponent(runId)}&order=submitted_at.asc`,
  )
}

export function openRemoteJob(jobs: RunRemoteJob[]): RunRemoteJob | undefined {
  return jobs
    .filter((job) => job.state === 'submitted' || job.state === 'running')
    .at(-1)
}
