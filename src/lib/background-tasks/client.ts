import { z } from 'zod'

import { t } from '#/copy'
import type { DataClient } from '#/lib/data-client'
import type { JsonValue } from '#/lib/workspace-admin'
import { formatAgo, formatDay } from '#/lib/format-date'
import { formatCount } from '#/lib/format-numbers'

export const TASK_KINDS = [
  'archive',
  'restore',
  'move_project',
  'assign',
  'set_field',
  'move_location',
] as const

export type TaskKind = (typeof TASK_KINDS)[number] | 'revert'

export const taskStateSchema = z.enum([
  'queued',
  'running',
  'stopping',
  'stopped',
  'done',
])

export type TaskState = z.infer<typeof taskStateSchema>

const taskSchema = z.object({
  id: z.string(),
  kind: z.string(),
  subject: z.string(),
  state: taskStateSchema,
  params: z.record(z.string(), z.unknown()).default({}),
  total: z.number(),
  done: z.number(),
  failed: z.number(),
  undoOfTaskId: z.string().nullable(),
  undone: z.boolean(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
  result: z
    .object({
      name: z.string().nullable(),
      bytes: z.number().nullable(),
      ready: z.boolean(),
      expired: z.boolean().catch(false),
      expiresAt: z.string().nullable().catch(null),
      error: z.string().nullable(),
    })
    .nullish(),
})

export type BackgroundTask = z.infer<typeof taskSchema>

const failureSchema = z.object({
  recordId: z.string(),
  identifier: z.string().nullable(),
  recordKind: z.string().nullable(),
  category: z.string().nullable(),
  message: z.string().nullable(),
  canRetry: z.boolean(),
})

export type TaskFailure = z.infer<typeof failureSchema>

const detailSchema = taskSchema.extend({ failures: z.array(failureSchema) })

export type BackgroundTaskDetail = z.infer<typeof detailSchema>

const startedSchema = z.object({
  id: z.string(),
  total: z.number(),
  state: taskStateSchema,
})

export const backgroundTaskKeys = {
  all: ['background-tasks'] as const,
  list: () => [...backgroundTaskKeys.all, 'list'] as const,
  detail: (id: string) => [...backgroundTaskKeys.all, 'detail', id] as const,
}

/** Selections up to this size are changed straight from the browser. */
export const BACKGROUND_THRESHOLD = 50

export const isOpen = (task: Pick<BackgroundTask, 'state'>): boolean =>
  task.state === 'queued' ||
  task.state === 'running' ||
  task.state === 'stopping'

export async function fetchBackgroundTasks(
  client: DataClient,
): Promise<BackgroundTask[]> {
  return z
    .array(taskSchema)
    .parse(await client.rpc('list_background_tasks', { p_limit: 20 }))
}

export async function fetchBackgroundTask(
  client: DataClient,
  id: string,
): Promise<BackgroundTaskDetail> {
  return detailSchema.parse(
    await client.rpc('get_background_task', { p_task_id: id }),
  )
}

export interface StartTaskInput {
  kind: (typeof TASK_KINDS)[number]
  items: readonly { id: string; version: number }[]
  params?: Record<string, JsonValue>
  subject: string
}

export async function startBackgroundExport(
  client: DataClient,
  projectId: string,
): Promise<z.infer<typeof startedSchema>> {
  return startedSchema.parse(
    await client.rpc('start_background_export', { p_project_id: projectId }),
  )
}

export async function startBackgroundTask(
  client: DataClient,
  input: StartTaskInput,
): Promise<z.infer<typeof startedSchema>> {
  return startedSchema.parse(
    await client.rpc('start_background_task', {
      p_kind: input.kind,
      p_items: input.items.map((item) => ({
        id: item.id,
        version: item.version,
      })),
      p_params: input.params ?? {},
      p_subject: input.subject,
    }),
  )
}

async function act(
  client: DataClient,
  rpc:
    'stop_background_task' | 'undo_background_task' | 'retry_background_task',
  id: string,
): Promise<void> {
  await client.rpc(rpc, { p_task_id: id })
}

export const stopBackgroundTask = (client: DataClient, id: string) =>
  act(client, 'stop_background_task', id)

export const undoBackgroundTask = (client: DataClient, id: string) =>
  act(client, 'undo_background_task', id)

export const retryBackgroundTask = (client: DataClient, id: string) =>
  act(client, 'retry_background_task', id)

type SubjectKey = 'sample' | 'experiment' | 'protocol' | 'material' | 'record'

const SUBJECTS: readonly SubjectKey[] = [
  'sample',
  'experiment',
  'protocol',
  'material',
  'record',
]

export function subjectWord(subject: string, count: number): string {
  const key = SUBJECTS.find((candidate) => candidate === subject) ?? 'record'

  return count === 1
    ? t(`backgroundTasks.subject.${key}`)
    : t(`backgroundTasks.subject.${key}Many`)
}

export function taskTitle(
  task: Pick<BackgroundTask, 'kind' | 'subject' | 'total'>,
): string {
  const values = {
    count: formatCount(task.total),
    subject: subjectWord(task.subject, task.total),
  }

  switch (task.kind) {
    case 'archive':
      return t('backgroundTasks.title.archive', values)
    case 'restore':
      return t('backgroundTasks.title.restore', values)
    case 'move_project':
      return t('backgroundTasks.title.move_project', values)
    case 'move_location':
      return t('backgroundTasks.title.move_location', values)
    case 'assign':
      return t('backgroundTasks.title.assign', values)
    case 'set_field':
      return t('backgroundTasks.title.set_field', values)
    case 'export_project':
      return t('backgroundTasks.title.export_project', values)
    default:
      return t('backgroundTasks.title.revert', values)
  }
}

/** The line under a task's title. */
export function taskLine(
  task: BackgroundTask,
  now: Date,
  startedAt?: number,
): string {
  const counts = {
    done: formatCount(task.done),
    total: formatCount(task.total),
    failed: formatCount(task.failed),
  }

  if (task.state === 'queued') return t('backgroundTasks.status.queued')

  if (task.state === 'stopping') return t('backgroundTasks.status.stopping')

  if (task.state === 'running') {
    const left = timeLeft(task, now, startedAt)

    return left
      ? t('backgroundTasks.status.runningLeft', { ...counts, left })
      : t('backgroundTasks.status.running', counts)
  }

  const when = whenText(task.finishedAt, now)

  if (task.state === 'stopped') {
    return t('backgroundTasks.status.stopped', { ...counts, when })
  }

  if (task.kind === 'export_project') {
    if (task.result?.error) {
      return t('backgroundTasks.status.exportFailed', {
        error: task.result.error,
      })
    }

    if (task.result?.expired) return t('backgroundTasks.status.exportExpired')

    return task.result?.expiresAt
      ? t('backgroundTasks.status.exportReadyUntil', {
          day: formatDay(task.result.expiresAt),
        })
      : t('backgroundTasks.status.exportReady', { when })
  }

  if (task.undone) return t('backgroundTasks.status.undone')

  return task.failed > 0
    ? t('backgroundTasks.status.doneFailed', { ...counts, when })
    : t('backgroundTasks.status.done', { when })
}

function timeLeft(
  task: BackgroundTask,
  now: Date,
  startedAt?: number,
): string | null {
  const processed = task.done + task.failed

  if (startedAt === undefined || processed < 20) return null

  const elapsed = now.getTime() - startedAt

  if (elapsed < 8_000) return null

  const remainingMs = (elapsed / processed) * (task.total - processed)
  const minutes = Math.round(remainingMs / 60_000)

  return minutes < 1
    ? t('backgroundTasks.status.left.seconds')
    : t('backgroundTasks.status.left.minutes', { count: minutes })
}

function whenText(iso: string | null, now: Date): string {
  return iso ? formatAgo(iso, now) : ''
}

export function failureReason(failure: TaskFailure): string {
  switch (failure.category) {
    case 'stale_version':
      return t('backgroundTasks.reasons.stale_version')
    case 'permission_denied':
      return t('backgroundTasks.reasons.permission_denied')
    case 'locked':
      return t('backgroundTasks.reasons.locked')
    default:
      return failure.message ?? t('library.bulk.errors.generic')
  }
}
