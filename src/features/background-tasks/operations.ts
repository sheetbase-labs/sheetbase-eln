import { defineOperations, input } from '#/lib/operations/descriptor'
import type { OperationInput } from '#/lib/operations/descriptor'

export const BACKGROUND_TASK_GET_TOOL = 'sheetbase.bgtask.get'
export const BACKGROUND_TASK_START_TOOL = 'sheetbase.bgtask.start'
export const BACKGROUND_TASK_STOP_TOOL = 'sheetbase.bgtask.stop'
export const BACKGROUND_TASK_UNDO_TOOL = 'sheetbase.bgtask.undo'
export const BACKGROUND_TASK_RETRY_TOOL = 'sheetbase.bgtask.retry'

const note = (
  name: string,
  type: OperationInput['type'],
  description: string,
  required = true,
  nullable = false,
): OperationInput => ({ ...input(name, type, required, nullable), description })

const WHO =
  'Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to.'

const TASK = note(
  'p_task_id',
  'uuid',
  'The task, from `start_background_task` or `list_background_tasks`.',
)

const EVENT_NOTES =
  'Payload carries `taskId`, `kind`, `subject`, `state`, `total`, `done` and `failed`.'

export const BACKGROUND_TASK_OPERATIONS = defineOperations([
  {
    name: 'start_background_task',
    label: 'Change many records in the background',
    summary: 'Archive, restore, move, assign or set a field on many records',
    description: `Queues one change for up to 50,000 records and returns \`{ id, total, state }\` at once. A background worker then does it record by record in short batches, so the lab keeps working and nobody's saves wait. \`p_kind\` is \`archive\`, \`restore\`, \`move_project\` (\`{ "project_id" }\`), \`assign\` (\`{ "assignee_user_id" }\`, null clears it), \`set_field\` (\`{ "field", "value" }\`) or \`move_location\` (\`{ "location" }\`, samples only). \`archive\` and \`restore\` take an optional \`{ "notes" }\` for samples. \`p_items\` is \`[{ id, version? }]\`; \`version\` is the \`metadata_version\` the caller saw, and a record that has changed since is refused as \`stale_version\` instead of overwritten (leave it out to use the current one). Every record goes through the same function a single save uses, so locks, workflows and the audit trail apply to each. One that fails is listed with a reason and the rest carry on. ${WHO} Sends \`background_task.started\`.`,
    kind: 'write',
    inputs: [
      note(
        'p_kind',
        'text',
        '`archive`, `restore`, `move_project`, `assign`, `set_field` or `move_location`.',
      ),
      note('p_items', 'json', 'The records, as `[{ id, version? }]`.'),
      note('p_params', 'json', 'What the kind needs, as above.', false, true),
      note(
        'p_subject',
        'text',
        'What the records are, such as `sample`, for the progress line. Defaults to `record`.',
        false,
        true,
      ),
    ],
    result: 'json',
    assistant: { tool: BACKGROUND_TASK_START_TOOL },
    pipeline: {},
    docsPage: 'background-tasks-api.md',
    events: [
      {
        name: 'background_task.started',
        family: 'administration',
        summary: 'A bulk change was queued to run in the background.',
        producer: {
          entityType: 'background_task',
          operation: 'update',
          when: { key: 'effect', equals: 'started' },
        },
        notes: EVENT_NOTES,
      },
    ],
  },
  {
    name: 'run_background_task_batch',
    label: 'Run the next batch of a background task',
    summary: 'Do the next records of a task now',
    description: `Does the next records of a queued or running task in one short transaction (at most about 0.4 s of work). The background worker calls this by itself until nothing is left; call it to drive a task from a script or pipeline instead. Returns \`{ id, state, total, done, failed, remaining }\`. ${WHO} Sends \`background_task.finished\` at the end.`,
    kind: 'write',
    inputs: [
      TASK,
      note(
        'p_limit',
        'int',
        'Most records in this batch, 1 to 200. Defaults to 25.',
        false,
        true,
      ),
    ],
    result: 'json',
    pipeline: {},
    docsPage: 'background-tasks-api.md',
    events: [
      {
        name: 'background_task.finished',
        family: 'administration',
        summary: 'A background task did its last record, or was stopped.',
        producer: {
          entityType: 'background_task',
          operation: 'update',
          when: { key: 'effect', equals: 'finished' },
        },
        notes: `${EVENT_NOTES} \`state\` is \`done\` or \`stopped\`.`,
      },
    ],
  },
  {
    name: 'start_background_export',
    label: 'Export a project in the background',
    summary: "Build a project's .eln archive on the worker",
    description: `Queues an \`.eln\` archive of every live experiment in a project, however many, and returns \`{ id, total, state }\` at once. The background worker reads them one at a time as the person who asked (so only what they can see is exported) and keeps the file; \`get_background_task\` then reports \`result.ready\` and the file is downloaded from \`GET /api/background-tasks/{id}/file\`. The same project's download route still refuses above 200 experiments. ${WHO} Sends \`background_task.started\`.`,
    kind: 'write',
    inputs: [note('p_project_id', 'uuid', 'The project to export.')],
    result: 'json',
    assistant: { tool: BACKGROUND_TASK_START_TOOL },
    pipeline: {},
    docsPage: 'background-tasks-api.md',
  },
  {
    name: 'report_background_export',
    label: 'Report how far a background export is',
    summary: 'The worker says how many experiments it has read',
    description: `Used by the background worker while it builds an export: records how many experiments are read and returns \`{ state, done, total }\`, so a stop shows up between experiments. ${WHO}`,
    kind: 'write',
    inputs: [TASK, note('p_done', 'int', 'Experiments read so far.')],
    result: 'json',
    pipeline: {},
    docsPage: 'background-tasks-api.md',
  },
  {
    name: 'finish_background_export',
    label: 'End a background export',
    summary: 'The worker stores the finished file, or the reason it failed',
    description: `Used by the background worker to end an export with the stored file (\`p_key\`, \`p_name\`, \`p_bytes\`), with an error (\`p_error\`), or, after a stop, with neither. Sends \`background_task.finished\`. ${WHO}`,
    kind: 'write',
    inputs: [
      TASK,
      note('p_key', 'text', 'Where the file is kept.', false, true),
      note('p_name', 'text', 'The file name without extension.', false, true),
      note('p_bytes', 'int', 'The file size in bytes.', false, true),
      note('p_error', 'text', 'Why it failed.', false, true),
    ],
    result: 'json',
    pipeline: {},
    docsPage: 'background-tasks-api.md',
  },
  {
    name: 'background_export_file',
    label: "Find a finished export's file",
    summary: 'Where a finished export is kept',
    description: `Returns \`{ key, name, bytes }\` for a finished export. The download route uses it; people download from the bell. ${WHO}`,
    kind: 'read',
    inputs: [TASK],
    result: 'json',
    pipeline: {},
    docsPage: 'background-tasks-api.md',
  },
  {
    name: 'stop_background_task',
    label: 'Stop a background task',
    summary: 'Stop a task after the batch it is on',
    description: `Stops a queued or running task after the batch it is on. Records already changed stay changed (\`undo_background_task\` puts them back); the rest are left as they were. ${WHO}`,
    kind: 'write',
    inputs: [TASK],
    result: 'json',
    assistant: { tool: BACKGROUND_TASK_STOP_TOOL },
    pipeline: {},
    docsPage: 'background-tasks-api.md',
  },
  {
    name: 'undo_background_task',
    label: 'Undo a background task',
    summary: 'Put back what a finished or stopped task changed',
    description: `Starts a second task that puts back what the first one changed, for archive, restore, move to project, assign and set field. Each record is put back only if nobody has changed it since; one that has is refused as \`stale_version\` and left as it is. Moving to a storage location can't be undone this way. Returns \`{ id, total, state }\` of the new task. ${WHO}`,
    kind: 'write',
    inputs: [TASK],
    result: 'json',
    assistant: { tool: BACKGROUND_TASK_UNDO_TOOL },
    pipeline: {},
    docsPage: 'background-tasks-api.md',
  },
  {
    name: 'retry_background_task',
    label: 'Try a background task’s failures again',
    summary: 'Try again the records that were changed by someone else first',
    description: `Starts a new task over the records that failed as \`stale_version\` (somebody changed them after the caller picked them), this time against their current version. Other failures (archived, locked, no permission) would fail again and are not included. Returns \`{ id, total, state }\`. ${WHO}`,
    kind: 'write',
    inputs: [TASK],
    result: 'json',
    assistant: { tool: BACKGROUND_TASK_RETRY_TOOL },
    pipeline: {},
    docsPage: 'background-tasks-api.md',
  },
  {
    name: 'get_background_task',
    label: 'See how a background task is going',
    summary: 'A task with its counts and up to 500 failed records',
    description: `Returns the task: \`state\` (\`queued\`, \`running\`, \`stopping\`, \`stopped\` or \`done\`), \`total\`, \`done\`, \`failed\`, \`undone\`, and up to 500 \`failures\` of \`{ recordId, identifier, category, message, canRetry }\`. \`category\` is one of \`stale_version\`, \`invalid_state\`, \`locked\`, \`draft_only\`, \`permission_denied\`, \`not_found\`, \`invalid_value\` or \`other\`. ${WHO} Changes nothing.`,
    kind: 'read',
    inputs: [TASK],
    result: 'json',
    assistant: {
      tool: BACKGROUND_TASK_GET_TOOL,
      presentation: 'answer',
      vocabulary: 'read',
    },
    pipeline: {},
    docsPage: 'background-tasks-api.md',
  },
  {
    name: 'list_background_tasks',
    label: 'List background tasks',
    summary: 'Your running tasks and those of the last two days',
    description: `Returns the caller's tasks that are still running, and those that started in the last two days, newest first, with the same fields as \`get_background_task\` except \`failures\`. ${WHO} Changes nothing.`,
    kind: 'read',
    inputs: [
      note(
        'p_limit',
        'int',
        'Most tasks, 1 to 100. Defaults to 20.',
        false,
        true,
      ),
    ],
    result: 'json',
    pipeline: {},
    docsPage: 'background-tasks-api.md',
  },
])
