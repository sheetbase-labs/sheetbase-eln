import { z } from 'zod'

import type { ProviderToolDef } from '#/lib/ai-providers/types'
import { invalid, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'

import { proposeLabMoveSchema, readLabMoveSchema } from './cards'
import type { LabMoveAction } from './cards'
import {
  LAB_MOVE_GET_TOOL,
  LAB_MOVE_START_TOOL,
  LAB_MOVE_STOP_TOOL,
  LAB_MOVE_UNDO_TOOL,
} from './operations'
import type { FeatureProposalOutcome, ToolArguments } from '../define.server'

const PAGE = '/settings/lab/move-in'

const NOTE =
  'The person sees a card and presses a button; nothing changes until they do.'

const moveSchema = z.object({
  id: z.string(),
  source: z.string(),
  status: z.enum(['draft', 'running', 'stopped', 'done', 'undoing', 'undone']),
  item_count: z.number(),
  done_count: z.number(),
  failed_count: z.number(),
  created_at: z.string(),
})

type Move = z.infer<typeof moveSchema>

export function labMoveReadDefs(): ProviderToolDef[] {
  return [
    toolDef(
      LAB_MOVE_GET_TOOL,
      'Say how a lab move from another system is going: whether it is running, stopped, done or undone, how many items of each kind came in, and which failed and why. Use it when the person asks how their move or migration is going. Changes nothing.',
      readLabMoveSchema,
    ),
  ]
}

export const isLabMoveReadTool = (name: string): boolean =>
  name === LAB_MOVE_GET_TOOL

export const isLabMoveProposalTool = (name: string): boolean =>
  name === LAB_MOVE_START_TOOL ||
  name === LAB_MOVE_STOP_TOOL ||
  name === LAB_MOVE_UNDO_TOOL

export function labMoveProposalDefs(): ProviderToolDef[] {
  return [
    toolDef(
      LAB_MOVE_START_TOOL,
      `Propose starting a checked lab move, or resuming a stopped one. Its items are saved in the background in small batches while the lab keeps working. A move is checked and filled on Settings, Lab setup, Move your lab in; if there is none yet, send the person there instead. ${NOTE}`,
      proposeLabMoveSchema,
    ),
    toolDef(
      LAB_MOVE_STOP_TOOL,
      `Propose stopping a running lab move after the batch it is on. What was saved stays and the move can be resumed. ${NOTE}`,
      proposeLabMoveSchema,
    ),
    toolDef(
      LAB_MOVE_UNDO_TOOL,
      `Propose undoing a finished or stopped lab move. It archives what the move brought in, keeping anything people have changed or used since; nothing is deleted. ${NOTE}`,
      proposeLabMoveSchema,
    ),
  ]
}

async function findMove(
  context: LabToolContext,
  id: string | undefined,
): Promise<Move | null> {
  const filter = id ? `&id=eq.${encodeURIComponent(id)}` : ''

  const rows = await context.client.list<unknown>(
    'lab_moves',
    `?select=id,source,status,item_count,done_count,failed_count,created_at${filter}&order=created_at.desc&limit=1`,
  )

  return rows.length ? moveSchema.parse(rows[0]) : null
}

const NO_MOVE =
  'There is no lab move here yet. Moves are set up on Settings, Lab setup, Move your lab in, by owners and admins.'

export async function runLabMoveReadTool(
  _name: string,
  args: ToolArguments,
  context: LabToolContext,
): Promise<{ text: string; isError: boolean }> {
  const parsed = readLabMoveSchema.safeParse(args)

  if (!parsed.success) return { text: invalid(parsed.error), isError: true }

  try {
    const move = await findMove(context, parsed.data.move)

    if (!move) return { text: NO_MOVE, isError: false }

    const detail = await context.client.rpc('get_lab_move', {
      p_move_id: move.id,
    })

    return {
      text: JSON.stringify({ move: detail, page: PAGE }),
      isError: false,
    }
  } catch {
    return {
      text: 'The move could not be read. Only owners and admins can see lab moves.',
      isError: true,
    }
  }
}

const ALLOWED: Record<LabMoveAction['kind'], readonly Move['status'][]> = {
  'lab_move.start': ['draft', 'stopped', 'done'],
  'lab_move.stop': ['running'],
  'lab_move.undo': ['done', 'stopped'],
}

const ACTION_OF = {
  [LAB_MOVE_START_TOOL]: 'lab_move.start',
  [LAB_MOVE_STOP_TOOL]: 'lab_move.stop',
  [LAB_MOVE_UNDO_TOOL]: 'lab_move.undo',
} as const satisfies Record<string, LabMoveAction['kind']>

const TOOL_OF = {
  'lab_move.start': LAB_MOVE_START_TOOL,
  'lab_move.stop': LAB_MOVE_STOP_TOOL,
  'lab_move.undo': LAB_MOVE_UNDO_TOOL,
} as const

const actionOf = (name: string): LabMoveAction['kind'] | undefined =>
  Object.entries(ACTION_OF).find(([tool]) => tool === name)?.[1]

const DOES: Record<LabMoveAction['kind'], (move: Move) => string> = {
  'lab_move.start': (move) =>
    move.status === 'draft'
      ? `saves ${move.item_count} checked item(s) in the background`
      : `carries on with the ${move.item_count - move.done_count} item(s) left, and tries the failed ones again`,
  'lab_move.stop': () => 'stops after the batch it is on; what was saved stays',
  'lab_move.undo': (move) =>
    `archives the ${move.done_count} item(s) it brought in, keeping any that people changed or used; nothing is deleted`,
}

export async function buildLabMoveProposal(
  name: string,
  args: ToolArguments,
  context: LabToolContext,
): Promise<FeatureProposalOutcome> {
  const kind = actionOf(name)

  if (!kind) return { ok: false, message: 'Unknown tool.' }
  const parsed = proposeLabMoveSchema.safeParse(args)

  if (!parsed.success) return { ok: false, message: invalid(parsed.error) }

  try {
    const move = await findMove(context, parsed.data.move)

    if (!move) return { ok: false, message: NO_MOVE }

    if (!ALLOWED[kind].includes(move.status)) {
      return {
        ok: false,
        message: `The move from ${move.source} is ${move.status}, so it can't be ${kind === 'lab_move.start' ? 'started' : kind === 'lab_move.stop' ? 'stopped' : 'undone'} now.`,
      }
    }

    if (kind === 'lab_move.start' && move.item_count === 0) {
      return {
        ok: false,
        message:
          'This move has no checked items yet. The person adds and checks their files on Settings, Lab setup, Move your lab in.',
      }
    }

    return {
      ok: true,
      proposal: {
        tool: TOOL_OF[kind],
        title: parsed.data.title,
        summary: parsed.data.summary,
        target: `Move from ${move.source}`,
        deepLink: PAGE,
        changes: [{ label: 'Does', before: null, after: DOES[kind](move) }],
        action: { kind, moveId: move.id } satisfies LabMoveAction,
      },
    }
  } catch {
    return {
      ok: false,
      message:
        'The move could not be read. Only owners and admins can change lab moves.',
    }
  }
}
