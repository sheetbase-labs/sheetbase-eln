import type { ProviderToolDef } from '#/lib/ai-providers/types'
import { toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type {
  AssistantProposal,
  ProposalChange,
} from '#/lib/assistant-proposals'
import { parse } from '#/lib/assistant-upkeep.server'
import {
  addStatus,
  defaultMoveTarget,
  draftProblems,
  removeStatus,
  renameStatus,
  sameDraft,
  setCategory,
  setNeedsReview,
  setNeedsSignature,
  toDraft,
  toPayload,
} from '#/lib/record-workflow-draft'
import type {
  DraftStatus,
  DraftWords,
  WorkflowDraft,
} from '#/lib/record-workflow-draft'
import {
  fetchRecordWorkflow,
  fetchWorkflowOverview,
  fetchWorkflowPreview,
} from '#/lib/record-workflows'
import type { RecordWorkflow } from '#/lib/record-workflows'
import { moveWord } from '#/lib/status-words'

import {
  WORKFLOW_SETTINGS_TOOL_NAMES,
  proposeRecordWorkflowChangeSchema,
  proposeRecordWorkflowPresetSchema,
  proposeRecordWorkflowResetSchema,
} from './settings-cards'
import type {
  WorkflowSettingsAction,
  WorkflowSettingsToolName,
} from './settings-cards'
import {
  RECORD_WORKFLOW_CHANGE_TOOL,
  RECORD_WORKFLOW_PRESET_TOOL,
  RECORD_WORKFLOW_RESET_TOOL,
} from './operations'

/**
 * Cards for changing record workflows (see `cards.ts`). Each builder reads
 * the workflow as it is, works out the change and returns a card that says
 * exactly what will happen, including where records move. Nothing is written
 * here.
 */
export type WorkflowSettingsOutcome =
  { ok: true; proposal: AssistantProposal } | { ok: false; message: string }

const NOTE =
  'The person sees a card and presses a button to do it; nothing changes until they do. Workflows are changed only by roles with the Workflows setting, and turning off review or signatures in a regulated lab needs an admin and a reason.'

const WORDS: DraftWords = {
  inReview: 'In review',
  approved: 'Approved',
  changesRequested: 'Changes requested',
  awaitingSignature: 'Awaiting signature',
  signed: 'Signed',
  newStatus: 'New status',
}

export function isWorkflowSettingsProposalTool(
  name: string,
): name is WorkflowSettingsToolName {
  return WORKFLOW_SETTINGS_TOOL_NAMES.includes(name)
}

export function workflowSettingsProposalDefs(): ProviderToolDef[] {
  return [
    toolDef(
      RECORD_WORKFLOW_CHANGE_TOOL,
      `Propose changing the statuses and rules a kind of record follows: add, rename, move to another category or remove statuses, and turn the review or signature rules on or off. The kind needs its own workflow first (propose a preset if it follows the default). Read the workflow first so names match. Records in a removed status move in the same step. ${NOTE}`,
      proposeRecordWorkflowChangeSchema,
    ),
    toolDef(
      RECORD_WORKFLOW_PRESET_TOOL,
      `Propose giving a kind of record (or the workspace default, kind "default") one of the three preset workflows: simple, reviewed or regulated. The card lists where existing records move. ${NOTE}`,
      proposeRecordWorkflowPresetSchema,
    ),
    toolDef(
      RECORD_WORKFLOW_RESET_TOOL,
      `Propose taking a kind of record back to the workspace default workflow, dropping its own. ${NOTE}`,
      proposeRecordWorkflowResetSchema,
    ),
  ]
}

const fail = (message: string): WorkflowSettingsOutcome => ({
  ok: false,
  message,
})

const pageFor = (kind: string | null) =>
  `/settings/lab/record-workflows?kind=${encodeURIComponent(kind ?? 'default')}`

const same = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase()

const CATEGORY_WORDS = {
  not_started: 'Not started',
  active: 'Active',
  in_review: 'In review',
  done: 'Done',
  cancelled: 'Cancelled',
} as const

const PRESET_WORDS = {
  simple: 'Simple',
  reviewed: 'Reviewed',
  regulated: 'Regulated',
  custom: 'Custom',
} as const

function card(
  tool: WorkflowSettingsToolName,
  input: { title: string; summary: string },
  rest: {
    target: string
    kind: string | null
    changes: ProposalChange[]
    action: WorkflowSettingsAction
  },
): WorkflowSettingsOutcome {
  return {
    ok: true,
    proposal: {
      tool,
      title: input.title,
      summary: input.summary,
      deepLink: pageFor(rest.kind),
      target: rest.target,
      changes: rest.changes,
      action: rest.action,
    },
  }
}

interface Current {
  kind: string | null
  label: string
  workflow: RecordWorkflow | null
  canManage: boolean
  regulated: boolean
  hasDefault: boolean
}

async function currentFor(
  kindArg: string,
  context: LabToolContext,
): Promise<{ ok: true; value: Current } | { ok: false; message: string }> {
  const { client } = context

  try {
    const overview = await fetchWorkflowOverview(client)
    const isDefault = kindArg.trim().toLowerCase() === 'default'

    if (isDefault) {
      return {
        ok: true,
        value: {
          kind: null,
          label: 'Workspace default',
          workflow: overview.default
            ? { ...overview.default, kind: '', canManage: overview.canManage }
            : null,
          canManage: overview.canManage,
          regulated: overview.regulatedLab,
          hasDefault: overview.default !== null,
        },
      }
    }

    const known = overview.kinds.find(
      (k) => same(k.kind, kindArg) || same(k.label, kindArg),
    )

    if (!known) {
      return {
        ok: false,
        message: `No record kind called "${kindArg}" has a workflow. Samples, materials and files keep their own states. Known kinds: ${overview.kinds.map((k) => k.kind).join(', ')}.`,
      }
    }

    return {
      ok: true,
      value: {
        kind: known.kind,
        label: known.label,
        workflow: await fetchRecordWorkflow(client, known.kind),
        canManage: overview.canManage,
        regulated: overview.regulatedLab,
        hasDefault: overview.default !== null,
      },
    }
  } catch {
    return {
      ok: false,
      message:
        'Workflows are only for roles with the Workflows setting, and this person does not have it.',
    }
  }
}

const REFUSED =
  'This person cannot change workflows: it needs the Workflows setting (manage). An owner can give a role that in Members and roles.'

function find(draft: WorkflowDraft, label: string): DraftStatus | null {
  return draft.statuses.find((s) => same(s.label, label)) ?? null
}

const yes = (value: boolean) => (value ? 'On' : 'Off')

export async function buildWorkflowSettingsProposal(
  name: WorkflowSettingsToolName,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Each tool case parses raw input before using it or accessing data.
  args: unknown,
  context: LabToolContext,
): Promise<WorkflowSettingsOutcome> {
  switch (name) {
    case RECORD_WORKFLOW_CHANGE_TOOL:
      return buildChange(args, context)
    case RECORD_WORKFLOW_PRESET_TOOL:
      return buildPreset(args, context)
    case RECORD_WORKFLOW_RESET_TOOL:
      return buildReset(args, context)
  }
}

async function buildChange(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Parsed straight away.
  args: unknown,
  context: LabToolContext,
): Promise<WorkflowSettingsOutcome> {
  const parsed = parse(proposeRecordWorkflowChangeSchema, args)

  if (!parsed.ok) return fail(parsed.message)
  const input = parsed.data
  const found = await currentFor(input.kind, context)

  if (!found.ok) return fail(found.message)
  const { kind, label, workflow, canManage, regulated } = found.value

  if (!canManage) return fail(REFUSED)

  if (!workflow || (kind !== null && workflow.source !== 'kind')) {
    return fail(
      `${label} has no workflow of its own to change. Propose a preset first (it follows ${kind === null ? 'the built-in statuses' : workflow?.source === 'workspace' ? 'the workspace default' : 'its built-in statuses'}).`,
    )
  }

  const before = toDraft(workflow)
  let draft = before
  const changes: ProposalChange[] = []
  const remap: Record<string, string> = {}

  let counts: Record<string, number> = {}

  try {
    const preview = await fetchWorkflowPreview(context.client, kind, null)

    counts = Object.fromEntries(preview.counts.map((c) => [c.key, c.count]))
  } catch {
    counts = {}
  }

  for (const item of input.renameStatuses ?? []) {
    const status = find(draft, item.from)

    if (!status) return fail(`There is no status called "${item.from}".`)
    draft = renameStatus(draft, status.uid, item.to.trim())
    changes.push({
      label: 'Rename',
      before: status.label,
      after: item.to.trim(),
    })
  }

  for (const item of input.moveStatuses ?? []) {
    const status = find(draft, item.name)

    if (!status) return fail(`There is no status called "${item.name}".`)
    draft = setCategory(draft, status.uid, item.category)
    changes.push({
      label: status.label,
      before: CATEGORY_WORDS[status.category],
      after: CATEGORY_WORDS[item.category],
    })
  }

  for (const item of input.addStatuses ?? []) {
    if (find(draft, item.name)) {
      return fail(`There is already a status called "${item.name}".`)
    }

    draft = addStatus(draft, item.category, item.name.trim()).draft
    changes.push({
      label: 'Add status',
      before: null,
      after: `${item.name.trim()} (${CATEGORY_WORDS[item.category]})`,
    })
  }

  for (const item of input.removeStatuses ?? []) {
    const status = find(draft, item.name)

    if (!status) return fail(`There is no status called "${item.name}".`)

    const target = item.moveRecordsTo
      ? find(draft, item.moveRecordsTo)
      : defaultMoveTarget(draft, status.uid)

    if (item.moveRecordsTo && !target) {
      return fail(`There is no status called "${item.moveRecordsTo}".`)
    }

    const records = status.key ? (counts[status.key] ?? 0) : 0

    if (records > 0) {
      if (!target?.key) {
        return fail(
          `${records} records are in "${status.label}"; say which status they move to.`,
        )
      }

      remap[status.key ?? ''] = target.key
    }

    draft = removeStatus(draft, status.uid)
    changes.push({
      label: 'Remove status',
      before: status.label,
      after:
        records > 0 && target
          ? `${records} records move to ${target.label}`
          : 'No records affected',
    })
  }

  if (input.needsReview !== undefined) {
    draft = setNeedsReview(draft, input.needsReview, WORDS)
  }

  if (input.needsSignature !== undefined) {
    draft = setNeedsSignature(draft, input.needsSignature, WORDS)
  }

  if (draft.needsReview !== before.needsReview) {
    changes.push({
      label: 'Needs a review',
      before: yes(before.needsReview),
      after: yes(draft.needsReview),
    })
  }

  if (draft.needsSignature !== before.needsSignature) {
    changes.push({
      label: 'Needs an electronic signature',
      before: yes(before.needsSignature),
      after: yes(draft.needsSignature),
    })
  }

  if (input.reasonWhenBackwards !== undefined) {
    draft = { ...draft, reasonWhenBackwards: input.reasonWhenBackwards }
    changes.push({
      label: 'Ask why when work goes backwards',
      before: yes(before.reasonWhenBackwards),
      after: yes(input.reasonWhenBackwards),
    })
  }

  if (input.requiredFields) {
    draft = { ...draft, requiredFields: [...input.requiredFields] }
    changes.push({
      label: 'Fill in before work starts',
      before: before.requiredFields.join(', ') || 'Nothing',
      after: input.requiredFields.join(', ') || 'Nothing',
    })
  }

  if (input.movedBy) {
    draft = { ...draft, movedBy: input.movedBy }
    changes.push({
      label: 'Who can move a record',
      before:
        before.movedBy === 'editors'
          ? 'Anyone who can edit it'
          : 'Owner and assignee',
      after:
        input.movedBy === 'editors'
          ? 'Anyone who can edit it'
          : 'Owner and assignee',
    })
  }

  const problems = draftProblems(draft)

  if (problems.length > 0) {
    return fail(
      `That would leave the workflow without a ${problems.includes('noStart') ? 'Not started' : 'Done'} status, or with an empty or repeated name (${problems.join(', ')}).`,
    )
  }

  if (sameDraft(before, draft)) return fail('Nothing would change.')

  const loosens =
    (before.needsSignature && !draft.needsSignature) ||
    (regulated && before.needsReview && !draft.needsReview)

  const reason = input.reason?.trim() || null

  if (loosens && !reason) {
    return fail(
      'This turns off review or signatures in a regulated lab. Only an admin can do that, and it needs a reason for the audit log. Ask the person why, then propose it again with the reason.',
    )
  }

  if (loosens && reason) {
    changes.push({ label: 'Reason (audit log)', before: null, after: reason })
  }

  return card(RECORD_WORKFLOW_CHANGE_TOOL, input, {
    target: label,
    kind,
    changes,
    action: {
      kind: 'record_workflow.change',
      workflowKind: kind,
      payload: toPayload(draft),
      expectedVersion: workflow.version,
      remap: Object.keys(remap).length > 0 ? remap : null,
      reason: loosens ? reason : null,
    },
  })
}

async function buildPreset(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Parsed straight away.
  args: unknown,
  context: LabToolContext,
): Promise<WorkflowSettingsOutcome> {
  const parsed = parse(proposeRecordWorkflowPresetSchema, args)

  if (!parsed.ok) return fail(parsed.message)
  const input = parsed.data
  const found = await currentFor(input.kind, context)

  if (!found.ok) return fail(found.message)
  const { kind, label, workflow, canManage } = found.value

  if (!canManage) return fail(REFUSED)

  const reason = input.reason?.trim() || null

  try {
    const preview = await fetchWorkflowPreview(
      context.client,
      kind,
      input.preset,
    )

    if (preview.needsReason && !reason) {
      return fail(
        'This turns off review or signatures in a regulated lab. Only an admin can do that, and it needs a reason for the audit log. Ask the person why, then propose it again with the reason.',
      )
    }

    const changes: ProposalChange[] = [
      {
        label: 'Workflow',
        before: workflow ? PRESET_WORDS[workflow.preset] : 'None set',
        after: PRESET_WORDS[input.preset],
      },
      ...preview.moves.map((move) => ({
        label: `${move.count} records`,
        before: moveWord(move.fromLabel, move.from),
        after: moveWord(move.toLabel, move.to),
      })),
    ]

    if (preview.needsReason && reason) {
      changes.push({ label: 'Reason (audit log)', before: null, after: reason })
    }

    return card(RECORD_WORKFLOW_PRESET_TOOL, input, {
      target: label,
      kind,
      changes,
      action: {
        kind: 'record_workflow.preset',
        workflowKind: kind,
        preset: input.preset,
        reason: preview.needsReason ? reason : null,
      },
    })
  } catch {
    return fail(
      'That workflow could not be previewed; check the kind and try again.',
    )
  }
}

async function buildReset(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Parsed straight away.
  args: unknown,
  context: LabToolContext,
): Promise<WorkflowSettingsOutcome> {
  const parsed = parse(proposeRecordWorkflowResetSchema, args)

  if (!parsed.ok) return fail(parsed.message)
  const input = parsed.data
  const found = await currentFor(input.kind, context)

  if (!found.ok) return fail(found.message)
  const { kind, label, workflow, canManage, hasDefault } = found.value

  if (!canManage) return fail(REFUSED)

  if (kind === null) {
    return fail('The workspace default is replaced with a preset, not removed.')
  }

  if (workflow?.source !== 'kind') {
    return fail(
      `${label} already follows ${hasDefault ? 'the workspace default' : 'its built-in statuses'}.`,
    )
  }

  const reason = input.reason?.trim() || null

  const preview = await fetchWorkflowPreview(context.client, kind, null).catch(
    () => null,
  )

  if (!preview) {
    return fail(
      'That workflow could not be previewed; check the kind and try again.',
    )
  }

  if (preview.needsReason && !reason) {
    return fail(
      'Handing this kind back turns off review or signatures in a regulated lab. Only an admin can do that, and it needs a reason for the audit log. Ask the person why, then propose it again with the reason.',
    )
  }

  const changes: ProposalChange[] = [
    {
      label: 'Workflow',
      before: `Its own (${PRESET_WORDS[workflow.preset]})`,
      after: hasDefault ? 'Workspace default' : 'Built-in statuses',
    },
    ...preview.moves.map((move) => ({
      label: `${move.count} records`,
      before: moveWord(move.fromLabel, move.from),
      after: moveWord(move.toLabel, move.to),
    })),
  ]

  if (preview.needsReason && reason) {
    changes.push({ label: 'Reason (audit log)', before: null, after: reason })
  }

  return card(RECORD_WORKFLOW_RESET_TOOL, input, {
    target: label,
    kind,
    changes,
    action: {
      kind: 'record_workflow.use_default',
      workflowKind: kind,
      reason: preview.needsReason ? reason : null,
    },
  })
}
