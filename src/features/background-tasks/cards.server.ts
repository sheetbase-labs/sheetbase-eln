import { z } from 'zod'

import type { ProviderToolDef } from '#/lib/ai-providers/types'
import { invalid, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import { idsInReview } from '#/lib/reviews'

import { proposeStartSchema, proposeTaskSchema, readTaskSchema } from './cards'
import type { BackgroundTaskAction } from './cards'
import {
  BACKGROUND_TASK_GET_TOOL,
  BACKGROUND_TASK_RETRY_TOOL,
  BACKGROUND_TASK_START_TOOL,
  BACKGROUND_TASK_STOP_TOOL,
  BACKGROUND_TASK_UNDO_TOOL,
} from './operations'
import type { FeatureProposalOutcome, ToolArguments } from '../define.server'

const NOTE =
  'The person sees a card and presses a button; nothing changes until they do.'

const taskSchema = z.object({
  id: z.string(),
  kind: z.string(),
  subject: z.string(),
  state: z.enum(['queued', 'running', 'stopping', 'stopped', 'done']),
  total: z.number(),
  done: z.number(),
  failed: z.number(),
  undone: z.boolean(),
})

type Task = z.infer<typeof taskSchema>

const KIND_WORDS = {
  archive: 'archive',
  restore: 'restore',
  move_project: 'move to a project',
  move_location: 'move to a storage location',
  assign: 'assign',
  set_field: 'set a field on',
  revert: 'put back',
  export_project: 'export as an .eln archive',
} as const satisfies Record<string, string>

const kindWord = (kind: string): string =>
  Object.entries(KIND_WORDS).find(([key]) => key === kind)?.[1] ?? kind

export function backgroundTaskReadDefs(): ProviderToolDef[] {
  return [
    toolDef(
      BACKGROUND_TASK_GET_TOOL,
      'Say how a bulk change that runs in the background is going: running, stopped or done, how many records are done, and which failed and why. Use it when the person asks about an archive, move or similar they started on many records. Changes nothing.',
      readTaskSchema,
    ),
  ]
}

export const isBackgroundTaskReadTool = (name: string): boolean =>
  name === BACKGROUND_TASK_GET_TOOL

export const isBackgroundTaskProposalTool = (name: string): boolean =>
  name === BACKGROUND_TASK_START_TOOL ||
  name === BACKGROUND_TASK_STOP_TOOL ||
  name === BACKGROUND_TASK_UNDO_TOOL ||
  name === BACKGROUND_TASK_RETRY_TOOL

export function backgroundTaskProposalDefs(): ProviderToolDef[] {
  return [
    toolDef(
      BACKGROUND_TASK_START_TOOL,
      `Propose archiving, restoring or moving many records at once (a project, or for samples a storage location). It runs in the background in small batches as the person, and each record is checked the way a single change is. Use it for more than a handful of records. ${NOTE}`,
      proposeStartSchema,
    ),
    toolDef(
      BACKGROUND_TASK_STOP_TOOL,
      `Propose stopping a running background task after the batch it is on. What was done stays done. ${NOTE}`,
      proposeTaskSchema,
    ),
    toolDef(
      BACKGROUND_TASK_UNDO_TOOL,
      `Propose undoing a finished or stopped background task: it puts back what it changed, except for records someone has changed since. ${NOTE}`,
      proposeTaskSchema,
    ),
    toolDef(
      BACKGROUND_TASK_RETRY_TOOL,
      `Propose trying again the records of a background task that failed only because someone changed them first. ${NOTE}`,
      proposeTaskSchema,
    ),
  ]
}

async function findTask(
  context: LabToolContext,
  id: string | undefined,
): Promise<Task | null> {
  if (id) {
    return taskSchema.parse(
      await context.client.rpc('get_background_task', { p_task_id: id }),
    )
  }

  const list = z
    .array(taskSchema)
    .parse(await context.client.rpc('list_background_tasks', { p_limit: 1 }))

  return list.at(0) ?? null
}

const NO_TASK =
  'There is no background task yet. They appear when someone changes many records at once.'

export async function runBackgroundTaskReadTool(
  _name: string,
  args: ToolArguments,
  context: LabToolContext,
): Promise<{ text: string; isError: boolean }> {
  const parsed = readTaskSchema.safeParse(args)

  if (!parsed.success) return { text: invalid(parsed.error), isError: true }

  try {
    const latest = await findTask(context, parsed.data.task)

    if (!latest) return { text: NO_TASK, isError: false }

    return {
      text: JSON.stringify({
        task: await context.client.rpc('get_background_task', {
          p_task_id: latest.id,
        }),
      }),
      isError: false,
    }
  } catch {
    return {
      text: 'The task could not be read. You can only see tasks you started.',
      isError: true,
    }
  }
}

const recordRow = z.object({
  id: z.string(),
  identifier: z.string(),
  kind: z.string(),
  metadata_version: z.number(),
  locked_at: z.string().nullable(),
})

/** The line that names what a card leaves out, or nothing. */
function leftOut(label: string, rows: readonly { identifier: string }[]) {
  if (rows.length === 0) return []

  return [
    {
      label,
      before: null,
      after: rows
        .slice(0, 10)
        .map((row) => row.identifier)
        .join(', '),
    },
  ]
}

async function buildStart(
  args: ToolArguments,
  context: LabToolContext,
): Promise<FeatureProposalOutcome> {
  const parsed = proposeStartSchema.safeParse(args)

  if (!parsed.success) return { ok: false, message: invalid(parsed.error) }

  const input = parsed.data

  if (input.kind === 'export_project') return buildExport(input, context)

  if (input.records.length === 0) {
    return { ok: false, message: 'Name the records to change.' }
  }

  if (input.kind === 'move_project' && !input.project) {
    return { ok: false, message: 'Moving to a project needs the project.' }
  }

  if (input.kind === 'move_location' && !input.location) {
    return { ok: false, message: 'Moving to a location needs the location.' }
  }

  const wanted = [...new Set(input.records.map((id) => id.trim()))]

  const matched = z
    .array(recordRow)
    .parse(
      await context.client.list<unknown>(
        'records',
        `?identifier=in.(${wanted.map((id) => `"${id.replaceAll('"', '')}"`).join(',')})&deleted_at=is.null&select=id,identifier,kind,metadata_version,locked_at`,
      ),
    )

  const found = new Set(matched.map((row) => row.identifier))
  const missing = wanted.filter((id) => !found.has(id))

  if (matched.length === 0) {
    return {
      ok: false,
      message: 'None of those IDs match a record you can see.',
    }
  }

  // A record that is signed or in review can't be archived, so the card leaves
  // it out and says so.
  const archiving = input.kind === 'archive'

  const reviewed = archiving
    ? await idsInReview(
        context.client,
        matched.map((row) => row.id),
      )
    : new Set<string>()

  const signed = matched.filter((row) => archiving && row.locked_at)

  const inReview = matched.filter(
    (row) => !row.locked_at && reviewed.has(row.id),
  )

  const rows = matched.filter(
    (row) => !archiving || (!row.locked_at && !reviewed.has(row.id)),
  )

  if (rows.length === 0) {
    return {
      ok: false,
      message:
        inReview.length === 0
          ? "Those records are signed, so they can't be archived."
          : signed.length === 0
            ? "Those records are in review, so they can't be archived until they are withdrawn or the review ends."
            : "Those records are signed or in review, so they can't be archived.",
    }
  }

  const subject =
    new Set(rows.map((row) => row.kind)).size === 1 ? rows[0].kind : 'record'

  const params: Record<string, string> = {}

  if (input.project) params.project_id = input.project

  if (input.location) params.location = input.location

  return {
    ok: true,
    proposal: {
      tool: BACKGROUND_TASK_START_TOOL,
      title: input.title,
      summary: input.summary,
      target: `${rows.length} ${subject}${rows.length === 1 ? '' : 's'}`,
      deepLink: null,
      changes: [
        {
          label: 'Does',
          before: null,
          after: `${kindWord(input.kind)} ${rows.length} record(s) in the background, one at a time, checking each as a single change is checked`,
        },
        ...leftOut('Signed, left as is', signed),
        ...leftOut('In review, left as is', inReview),
        ...(missing.length > 0
          ? [
              {
                label: 'Not found',
                before: null,
                after: missing.slice(0, 10).join(', '),
              },
            ]
          : []),
      ],
      action: {
        kind: 'background_task.start',
        taskKind: input.kind,
        items: rows.map((row) => ({
          id: row.id,
          version: row.metadata_version,
        })),
        params,
        subject,
      } satisfies BackgroundTaskAction,
    },
  }
}

async function buildExport(
  input: z.infer<typeof proposeStartSchema>,
  context: LabToolContext,
): Promise<FeatureProposalOutcome> {
  if (!input.project) {
    return { ok: false, message: 'Exporting needs the project.' }
  }

  const projects = z
    .array(z.object({ id: z.string(), key: z.string(), title: z.string() }))
    .parse(
      await context.client.list<unknown>(
        'projects',
        `?id=eq.${input.project}&select=id,key,title`,
      ),
    )

  const project = projects.at(0)

  if (!project) {
    return { ok: false, message: "That project isn't one you can see." }
  }

  return {
    ok: true,
    proposal: {
      tool: BACKGROUND_TASK_START_TOOL,
      title: input.title,
      summary: input.summary,
      target: `${project.key} ${project.title}`,
      deepLink: null,
      changes: [
        {
          label: 'Does',
          before: null,
          after: `Builds an .eln archive of the project's experiments in the background; the file is in the bell when it's ready`,
        },
      ],
      action: {
        kind: 'background_task.start',
        taskKind: 'export_project',
        items: [],
        params: { project_id: project.id },
        subject: 'experiment',
      } satisfies BackgroundTaskAction,
    },
  }
}

const ALLOWED = {
  'background_task.stop': ['queued', 'running'],
  'background_task.undo': ['done', 'stopped'],
  'background_task.retry': ['done', 'stopped'],
} as const

const TOOL_OF = {
  'background_task.stop': BACKGROUND_TASK_STOP_TOOL,
  'background_task.undo': BACKGROUND_TASK_UNDO_TOOL,
  'background_task.retry': BACKGROUND_TASK_RETRY_TOOL,
} as const

const KIND_OF = {
  [BACKGROUND_TASK_STOP_TOOL]: 'background_task.stop',
  [BACKGROUND_TASK_UNDO_TOOL]: 'background_task.undo',
  [BACKGROUND_TASK_RETRY_TOOL]: 'background_task.retry',
} as const

export async function buildBackgroundTaskProposal(
  name: string,
  args: ToolArguments,
  context: LabToolContext,
): Promise<FeatureProposalOutcome> {
  if (name === BACKGROUND_TASK_START_TOOL) {
    try {
      return await buildStart(args, context)
    } catch {
      return { ok: false, message: 'The records could not be looked up.' }
    }
  }

  const kind = Object.entries(KIND_OF).find(([tool]) => tool === name)?.[1]

  if (!kind) return { ok: false, message: 'Unknown tool.' }

  const parsed = proposeTaskSchema.safeParse(args)

  if (!parsed.success) return { ok: false, message: invalid(parsed.error) }

  try {
    const task = await findTask(context, parsed.data.task)

    if (!task) return { ok: false, message: NO_TASK }

    // SAFETY: ALLOWED lists task state names; widened only to search it.
    if (!(ALLOWED[kind] as readonly string[]).includes(task.state)) {
      return {
        ok: false,
        message: `That task is ${task.state}, so this isn't possible now.`,
      }
    }

    const does =
      kind === 'background_task.stop'
        ? 'stops after the batch it is on; what was done stays done'
        : kind === 'background_task.undo'
          ? `puts back the ${task.done} record(s) it changed, except any someone changed since`
          : 'tries again the records that someone else changed first'

    return {
      ok: true,
      proposal: {
        tool: TOOL_OF[kind],
        title: parsed.data.title,
        summary: parsed.data.summary,
        target: `${kindWord(task.kind)} ${task.total} ${task.subject}(s)`,
        deepLink: null,
        changes: [{ label: 'Does', before: null, after: does }],
        action: { kind, taskId: task.id } satisfies BackgroundTaskAction,
      },
    }
  } catch {
    return {
      ok: false,
      message:
        'The task could not be read. You can only change your own tasks.',
    }
  }
}
