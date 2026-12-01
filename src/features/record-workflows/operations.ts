/**
 * Reading a record workflow on the API, the SDKs, MCP (`sheetbase.lab.act`),
 * the assistant and pipeline actions. Changing a workflow is its own work
 * (Settings → Workflows) and arrives with its own operations and events.
 */
import { defineOperations, input } from '#/lib/operations/descriptor'

export const RECORD_WORKFLOW_READ_TOOL = 'sheetbase.record_workflow.read'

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
])
