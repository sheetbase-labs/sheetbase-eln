/**
 * Reading a kind of record as a board: one column per status of its workflow,
 * with the records standing in each. The same read serves the board view on
 * every record list, the API, MCP (`sheetbase.lab.act`), the assistant and
 * pipeline steps.
 */
import { defineOperations, input } from '#/lib/operations/descriptor'

export const RECORD_BOARD_READ_TOOL = 'sheetbase.record_board.read'

export const RECORD_BOARD_OPERATIONS = defineOperations([
  {
    name: 'record_board',
    label: 'List records by status',
    summary: 'One column per status of a kind’s workflow, with its records',
    description:
      'Lists the records of one kind as a board: every status of the workflow the kind follows, in category order (`not_started`, `active`, `in_review`, `done`, `cancelled`), each with its `key`, `label`, `category`, how many records stand there (`count`) and the most recently updated ones (`records`: `id`, `identifier`, `title`, `status`, `projectId`, `metadataVersion`, `updatedAt`, `locked`). A record whose status the workflow no longer names gets a column of its own with `inWorkflow: false`. Archived and deleted records are left out. Reads only the records the caller may see. Changes nothing; move a record with `move_record`.',
    kind: 'read',
    scope: 'lab:read',
    inputs: [
      {
        ...input('p_kind', 'text'),
        description:
          'The record kind, such as `experiment`, `report` or a record model key.',
      },
      {
        ...input('p_project_id', 'uuid', false, true),
        description: 'Only the records of this project.',
      },
      {
        ...input('p_limit', 'int', false, true),
        description:
          'How many records to return in each column, newest first: 1 to 100, default 25. `count` always counts them all.',
      },
    ],
    result: 'json',
    assistant: {
      tool: RECORD_BOARD_READ_TOOL,
      presentation: 'answer',
      vocabulary: 'read',
    },
    pipeline: {},
    docsPage: 'record-board-api.md',
  },
])
