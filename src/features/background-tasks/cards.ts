import { z } from 'zod'

import type {
  BACKGROUND_TASK_RETRY_TOOL,
  BACKGROUND_TASK_START_TOOL,
  BACKGROUND_TASK_STOP_TOOL,
  BACKGROUND_TASK_UNDO_TOOL,
} from './operations'

export type BackgroundTaskProposeToolName =
  | typeof BACKGROUND_TASK_START_TOOL
  | typeof BACKGROUND_TASK_STOP_TOOL
  | typeof BACKGROUND_TASK_UNDO_TOOL
  | typeof BACKGROUND_TASK_RETRY_TOOL

export const TASK_KINDS = [
  'archive',
  'restore',
  'move_project',
  'move_location',
  'export_project',
] as const

export const proposeStartSchema = z.strictObject({
  title: z.string().min(1).max(120),
  summary: z.string().min(1).max(400),
  kind: z
    .enum(TASK_KINDS)
    .describe(
      'archive, restore, move_project (needs project), move_location (samples only, needs location) or export_project (needs project; builds its .eln archive in the background, any size).',
    ),
  records: z
    .array(z.string().min(1).max(80))
    .max(500)
    .default([])
    .describe(
      'The IDs of the records, such as SMP-2253. Leave empty for export_project.',
    ),
  project: z
    .string()
    .uuid()
    .optional()
    .describe(
      'For move_project: the project to move them to. For export_project: the project to export.',
    ),
  location: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe('For move_location: the storage location text.'),
})

export const proposeTaskSchema = z.strictObject({
  title: z.string().min(1).max(120),
  summary: z.string().min(1).max(400),
  task: z
    .string()
    .uuid()
    .optional()
    .describe('The background task. Leave out for the latest one.'),
})

export const readTaskSchema = z.strictObject({
  task: z
    .string()
    .uuid()
    .optional()
    .describe('The background task. Leave out for the latest one.'),
})

export type BackgroundTaskAction =
  | {
      kind: 'background_task.start'
      taskKind: (typeof TASK_KINDS)[number]
      items: { id: string; version: number }[]
      params: Record<string, string>
      subject: string
    }
  | {
      kind:
        | 'background_task.stop'
        | 'background_task.undo'
        | 'background_task.retry'
      taskId: string
    }

export function isBackgroundTaskAction(action: {
  kind: string
}): action is BackgroundTaskAction {
  return (
    action.kind === 'background_task.start' ||
    action.kind === 'background_task.stop' ||
    action.kind === 'background_task.undo' ||
    action.kind === 'background_task.retry'
  )
}
