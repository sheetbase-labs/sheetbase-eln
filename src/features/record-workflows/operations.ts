/**
 * Reading a record workflow and moving a record by it, on the API, the SDKs,
 * MCP (`sheetbase.lab.act`), the assistant and pipeline actions. Changing a
 * workflow is its own work (Settings → Workflows) with its own operations and
 * events.
 */
import { defineOperations, input } from '#/lib/operations/descriptor'

export const RECORD_WORKFLOW_READ_TOOL = 'sheetbase.record_workflow.read'
export const RECORD_MOVE_TOOL = 'sheetbase.record.move'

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
])
