import { z } from 'zod'

import { PIPELINE_REMOTE_OPERATIONS } from './operations'
import { assistantToolsFrom } from '#/lib/operations/descriptor'

export const LAKEHOUSE_SQL_TOOL = 'sheetbase.pipeline_remote.lakehouse_sql'

export const PIPELINE_REMOTE_PROPOSE_TOOL_NAMES: readonly string[] =
  assistantToolsFrom(PIPELINE_REMOTE_OPERATIONS, 'propose')

export type PipelineRemoteProposeToolName = typeof LAKEHOUSE_SQL_TOOL

export const PIPELINE_REMOTE_READ_TOOL = 'sheetbase.pipeline_remote.read'

export const PIPELINE_REMOTE_READ_TOOL_NAMES = [
  PIPELINE_REMOTE_READ_TOOL,
] as const

export const proposeLakehouseSqlSchema = z.strictObject({
  title: z.string().min(1).max(120),
  summary: z.string().min(1).max(400),
  enabled: z
    .boolean()
    .describe('True lets pipeline steps read open tables with SQL.'),
})

export type PipelineRemoteAction = {
  kind: 'pipeline.lakehouse_sql'
  workspaceId: string
  enabled: boolean
}

const KINDS: readonly string[] = ['pipeline.lakehouse_sql']

export function isPipelineRemoteAction(action: {
  kind: string
}): action is PipelineRemoteAction {
  return KINDS.includes(action.kind)
}
