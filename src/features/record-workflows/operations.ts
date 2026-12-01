/**
 * Record workflows on the API, the SDKs, MCP (`sheetbase.lab.act`), the
 * assistant and pipeline actions: reading one, moving a record by it,
 * previewing a change, and the three ways to change one (save, start from a
 * preset, hand back to the workspace default). Changing one needs the
 * Workflows settings area (manage); taking review or signatures away from a
 * regulated lab needs an admin in the app and a reason.
 */
import { defineOperations, input } from '#/lib/operations/descriptor'
import type { OperationInput } from '#/lib/operations/descriptor'

export const RECORD_WORKFLOW_READ_TOOL = 'sheetbase.record_workflow.read'
export const RECORD_MOVE_TOOL = 'sheetbase.record.move'
export const RECORD_WORKFLOW_CHANGE_TOOL = 'sheetbase.record_workflow.change'
export const RECORD_WORKFLOW_PRESET_TOOL = 'sheetbase.record_workflow.preset'

export const RECORD_WORKFLOW_RESET_TOOL =
  'sheetbase.record_workflow.use_default'

const note = (
  name: string,
  type: OperationInput['type'],
  description: string,
  required = true,
  nullable = false,
): OperationInput => ({ ...input(name, type, required, nullable), description })

const card = (tool: string) => ({
  tool,
  presentation: 'card' as const,
  vocabulary: 'propose' as const,
})

const KIND =
  'The record kind, such as `experiment`, `report` or a record model key; null is the workspace default that kinds without their own follow.'

const REMAP =
  'Where records go when their status is not in the new workflow, as `{"old_key": "new_key"}`. A status you leave out moves its records to the first status of the same category.'

const REASON =
  'Why. Needed when the change takes review or signatures away from a regulated lab, and then only an admin acting in the app may do it; it is written to the audit log.'

const WHO =
  'Needs the Workflows setting (manage). A token acts as the person it belongs to.'

export const RECORD_WORKFLOW_OPERATIONS = defineOperations([
  {
    name: 'record_workflow',
    label: 'Read a record workflow',
    summary: 'The statuses and rules a kind of record follows',
    description:
      "Returns the workflow a kind of record follows in the workspace: its statuses in order, each with its `key`, `label`, `category` (`not_started`, `active`, `in_review`, `done` or `cancelled`), whether new records start there (`isInitial`) and what alone may set it (`setBy`), and its rules (`needsReview`, `needsSignature`, `reasonWhenBackwards`, `requiredFields`, `movedBy`). `source` says whether it is the kind's own workflow, the workspace default or the built-in one; `canManage` whether the caller may change it. Samples, materials and files have no workflow. Changes nothing.",
    kind: 'read',
    scope: 'lab:read',
    inputs: [
      {
        ...input('p_kind', 'text'),
        description:
          'The record kind, such as `experiment`, `report` or a record model key.',
      },
    ],
    result: 'json',
    assistant: {
      tool: RECORD_WORKFLOW_READ_TOOL,
      presentation: 'answer',
      vocabulary: 'read',
    },
    pipeline: {},
    docsPage: 'record-workflows-api.md',
  },
  {
    name: 'move_record',
    label: 'Move a record to another status',
    summary: 'Move a record to a status of its workflow',
    description:
      "Moves a record to any status of the workflow its kind follows (read it with `record_workflow`) and keeps the rules: a status that only a review, an approval or a signature sets is refused, a workflow that needs review reaches a done status only through its approval, moving back to an earlier category needs a `p_reason`, the workflow's required fields must be filled before a record leaves not started, and a signed (locked) record stays locked. Built-in workflows keep today's moves: an experiment's fixed moves and a template's list. Returns the record. Sends `record.status_changed`.",
    kind: 'write',
    scope: 'projects:write',
    inputs: [
      {
        ...input('p_record_id', 'uuid'),
        description: 'The record (`records.id`).',
      },
      {
        ...input('p_to_status', 'text'),
        description:
          "The `key` of a status in the record's workflow, such as `in_progress`.",
      },
      {
        ...input('p_expected_metadata_version', 'bigint'),
        description:
          'The `metadata_version` you last read. A stale one is refused.',
      },
      {
        ...input('p_reason', 'text', false, true),
        description: 'Why, in a sentence. Required to move back.',
      },
    ],
    result: 'row:records',
    assistant: { tool: RECORD_MOVE_TOOL },
    pipeline: {},
    docsPage: 'record-moves-api.md',
  },
  {
    name: 'record_workflow_overview',
    label: 'List record workflows',
    summary: 'Every kind with the workflow it follows',
    description:
      'Lists every kind of record that has a workflow with what it follows (`kind`, `built_in` or `workspace` or its own), its preset, its number of statuses and how many records it has, plus the workspace default workflow when there is one, whether the lab is regulated and what the caller may do (`level`: `view` or `manage`). Needs the Workflows setting (view or manage).',
    kind: 'read',
    scope: 'lab:read',
    inputs: [],
    result: 'json',
    pipeline: {},
    docsPage: 'record-workflows-api.md',
  },
  {
    name: 'record_workflow_preview',
    label: 'Preview a record workflow change',
    summary: 'What a preset would do before it is applied',
    description:
      'Returns how many records sit in each status a kind follows now (`counts`) and, with a preset (`simple`, `reviewed` or `regulated`), the workflow it would give (`workflow`), where each record would move (`moves`, `from` and `to` with their labels and the number of records) and whether the change needs a reason (`needsReason`). Changes nothing. Needs the Workflows setting (view or manage).',
    kind: 'read',
    scope: 'lab:read',
    inputs: [
      note('p_kind', 'text', KIND, true, true),
      note(
        'p_preset',
        'text',
        '`simple`, `reviewed` or `regulated`. Leave it out to count records only.',
        false,
        true,
      ),
    ],
    result: 'json',
    pipeline: {},
    docsPage: 'record-workflows-api.md',
  },
  {
    name: 'save_record_workflow',
    label: 'Save a record workflow',
    summary: 'Replace the statuses and rules a kind follows',
    description: `Gives a kind of record its own workflow, or changes it, from the whole list of statuses and the rules: \`{"statuses": [{"key"?, "label", "category", "isInitial"?, "setBy"?}], "needsReview"?, "needsSignature"?, "reasonWhenBackwards"?, "requiredFields"?, "movedBy"?}\`. Keep a status's \`key\` to keep it (records store the key); a status without one is new. Rules left out keep their current value. Records in a status that is no longer listed move in the same call. Returns the workflow, \`recordsMoved\` and \`moves\`. ${WHO} Sends \`record_workflow.updated\`.`,
    kind: 'write',
    scope: 'schema:write',
    inputs: [
      note('p_kind', 'text', KIND, true, true),
      note('p_workflow', 'json', 'The statuses and rules, as above.'),
      note(
        'p_expected_version',
        'int',
        "The kind's own workflow version you started from (0 when it follows the default or the built-in one). Refused when someone changed it since.",
        false,
        true,
      ),
      note('p_remap', 'json', REMAP, false, true),
      note('p_reason', 'text', REASON, false, true),
    ],
    result: 'json',
    assistant: card(RECORD_WORKFLOW_CHANGE_TOOL),
    pipeline: {},
    docsPage: 'record-workflows-api.md',
    events: [
      {
        name: 'record_workflow.updated',
        family: 'administration',
        summary: 'A record workflow was changed.',
        producer: { entityType: 'record_workflow', operation: 'update' },
        notes:
          'Sent by `save_record_workflow`, `apply_record_workflow_preset` and `remove_record_workflow`. Payload carries `kind` (null for the workspace default), `preset`, `version`, `needsReview`, `needsSignature`, `recordsMoved`, `guarded` (review or signatures were turned off) and `reason`.',
      },
    ],
  },
  {
    name: 'apply_record_workflow_preset',
    label: 'Start a record workflow from a preset',
    summary: 'Give a kind the Simple, Reviewed or Regulated workflow',
    description: `Replaces what a kind follows with a preset: \`simple\` (work starts and finishes, no review), \`reviewed\` (someone else approves) or \`regulated\` (review, then an electronic signature that locks the record). Records in a status the preset lacks move to the first status of the same category, or where \`p_remap\` says; preview it first with \`record_workflow_preview\`. Returns the workflow, \`recordsMoved\` and \`moves\`. ${WHO} Sends \`record_workflow.updated\`.`,
    kind: 'write',
    scope: 'schema:write',
    inputs: [
      note('p_kind', 'text', KIND, true, true),
      note('p_preset', 'text', '`simple`, `reviewed` or `regulated`.'),
      note('p_remap', 'json', REMAP, false, true),
      note('p_reason', 'text', REASON, false, true),
    ],
    result: 'json',
    assistant: card(RECORD_WORKFLOW_PRESET_TOOL),
    pipeline: {},
    docsPage: 'record-workflows-api.md',
  },
  {
    name: 'remove_record_workflow',
    label: 'Use the workspace default workflow',
    summary: 'Take a kind back to the workspace default',
    description: `Removes a kind's own workflow so it follows the workspace default (or the built-in workflow when there is none). Records in a status the default lacks move to the first status of the same category, or where \`p_remap\` says. Returns the workflow the kind follows now, \`recordsMoved\` and \`moves\`. ${WHO} Sends \`record_workflow.updated\`.`,
    kind: 'write',
    scope: 'schema:write',
    inputs: [
      note('p_kind', 'text', 'The record kind.'),
      note('p_remap', 'json', REMAP, false, true),
      note('p_reason', 'text', REASON, false, true),
    ],
    result: 'json',
    assistant: card(RECORD_WORKFLOW_RESET_TOOL),
    pipeline: {},
    docsPage: 'record-workflows-api.md',
  },
])
