import type { ProviderToolDef } from '#/lib/ai-providers/types'
import { invalid, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import { findRecord } from '#/lib/assistant-planning.server'
import type { AssistantProposal } from '#/lib/assistant-proposals'
import { fetchRecordWorkflow } from '#/lib/record-workflows'

import { proposeMoveRecordSchema } from './cards'
import type {
  RecordWorkflowAction,
  RecordWorkflowProposeToolName,
} from './cards'
import { RECORD_MOVE_TOOL } from './operations'

/**
 * The move card (see `cards.ts`). The builder finds the record under the
 * person's own access, reads the workflow its kind follows, and returns a card
 * that says what changes. Nothing is written here.
 */

export type MoveRecordOutcome =
  { ok: true; proposal: AssistantProposal } | { ok: false; message: string }

const NOTE =
  'The person sees a card and presses a button to do it; nothing changes until they do.'

export function isMoveRecordProposalTool(
  name: string,
): name is RecordWorkflowProposeToolName {
  return name === RECORD_MOVE_TOOL
}

export function moveRecordProposalDefs(): ProviderToolDef[] {
  return [
    toolDef(
      RECORD_MOVE_TOOL,
      `Propose moving a record to another status of its workflow, such as starting it, sending it to a lab's own review step or cancelling it. Read the workflow first with sheetbase.record_workflow.read when unsure which statuses exist. A status only a review, approval or signature sets cannot be proposed; moving back needs a reason. ${NOTE}`,
      proposeMoveRecordSchema,
    ),
  ]
}

export async function buildMoveRecordProposal(
  name: RecordWorkflowProposeToolName,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Raw external tool arguments; parsed with the tool's schema before any field is read.
  args: unknown,
  context: LabToolContext,
): Promise<MoveRecordOutcome> {
  const parsed = proposeMoveRecordSchema.safeParse(args)

  if (!parsed.success) return { ok: false, message: invalid(parsed.error) }
  const input = parsed.data
  const found = await findRecord(context.client, input.record)

  if (!found.ok) return { ok: false, message: found.message }
  const record = found.value

  const workflow = await fetchRecordWorkflow(context.client, record.kind).catch(
    () => null,
  )

  if (!workflow)
    return {
      ok: false,
      message: `${record.identifier} keeps its own states and has no workflow to move through.`,
    }
  const wanted = input.status.trim().toLowerCase()

  const target = workflow.statuses.find(
    (s) => s.key === wanted || s.label.toLowerCase() === wanted,
  )

  if (!target)
    return {
      ok: false,
      message: `${record.kind} records here have these statuses: ${workflow.statuses.map((s) => s.label).join(', ')}.`,
    }

  if (target.key === record.status)
    return {
      ok: false,
      message: `${record.identifier} is already ${target.label}.`,
    }

  if (target.setBy)
    return {
      ok: false,
      message: `${target.label} is set by a review or signature, so it cannot be moved to by hand. Send the record for review instead.`,
    }
  const current = workflow.statuses.find((s) => s.key === record.status)

  const action: RecordWorkflowAction = {
    kind: 'record_workflow.move',
    recordId: record.id,
    status: target.key,
    expectedMetadataVersion: Number(record.metadata_version),
    reason: input.reason ?? null,
  }

  return {
    ok: true,
    proposal: {
      tool: name,
      title: input.title,
      summary: input.summary,
      target: `${record.identifier} · ${record.title}`,
      deepLink: `/records/${record.id}`,
      changes: [
        {
          label: 'Status',
          before: current?.label ?? record.status,
          after: target.label,
        },
        ...(input.reason
          ? [{ label: 'Reason', before: '', after: input.reason }]
          : []),
      ],
      action,
    },
  }
}
