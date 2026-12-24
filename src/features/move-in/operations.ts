import { defineOperations, input } from '#/lib/operations/descriptor'
import type { OperationInput } from '#/lib/operations/descriptor'

export const LAB_MOVE_GET_TOOL = 'sheetbase.labmove.get'
export const LAB_MOVE_START_TOOL = 'sheetbase.labmove.start'
export const LAB_MOVE_STOP_TOOL = 'sheetbase.labmove.stop'
export const LAB_MOVE_UNDO_TOOL = 'sheetbase.labmove.undo'

const note = (
  name: string,
  type: OperationInput['type'],
  description: string,
  required = true,
  nullable = false,
): OperationInput => ({ ...input(name, type, required, nullable), description })

const WHO = 'For owners and admins. A token acts as the person it belongs to.'

const MOVE = note('p_move_id', 'uuid', 'The move, from `create_lab_move`.')

const EVENT_NOTES =
  'Payload carries `moveId`, `source` (the old system), `status`, `items`, `done`, `failed` and `undone`.'

export const LAB_MOVE_OPERATIONS = defineOperations([
  {
    name: 'create_lab_move',
    label: 'Start moving a lab in',
    summary: 'Open a move of a lab’s exports from another system',
    description: `Opens a move in \`draft\`. Add the checked items with \`add_lab_move_items\`, then \`start_lab_move\`. \`p_project_id\` is the project for items that name none; \`p_storage_room_id\` is the room new freezers go in. Nothing is saved until the move starts. ${WHO}`,
    kind: 'write',
    inputs: [
      note(
        'p_source',
        'text',
        'The system the lab is moving from, such as "LabGuru". Shown on every moved-in item.',
      ),
      note(
        'p_project_id',
        'uuid',
        'Project for items that name none.',
        false,
        true,
      ),
      note(
        'p_storage_room_id',
        'uuid',
        'Room new freezers go in.',
        false,
        true,
      ),
      note(
        'p_left_out',
        'int',
        'Rows the check left out on purpose, kept apart from failures.',
        false,
        true,
      ),
      note(
        'p_already_in',
        'int',
        'Rows the check matched to something already in Sheetbase.',
        false,
        true,
      ),
    ],
    result: 'json',
    pipeline: {},
    docsPage: 'lab-move-api.md',
  },
  {
    name: 'add_lab_move_items',
    label: 'Add items to a lab move',
    summary: 'Add checked items to a move, in the order they are saved',
    description: `Adds up to 5,000 items a call and 50,000 a move, while the move is a draft. Items are saved in the order given, so send people, then storage, projects, registry entries, samples and materials, with a parent before the samples made from it. Notebooks and data files are saved last, whatever the order. Each item is \`{ kind, key, name, oldId?, type?, quantity?, storagePlace?, barcode?, email?, description?, notes?, project?, madeFrom?, firstMadeOn?, firstMadeBy?, recordedApprovals?, recordKind? }\`; \`kind\` is \`people\`, \`storage\`, \`projects\`, \`registry\` (needs \`recordKind\`), \`samples\`, \`materials\`, \`notebooks\` (an .eln archive stored as a project file, named by \`fileRecordId\`; its experiments arrive as drafts) or \`datafiles\` (a CSV, TSV or Excel file of up to 3,000 rows uploaded through the data import, named by \`importFileId\`; it becomes a dataset in the project, with old IDs swapped for the records they moved in as). Give a file's \`sha256\` so a re-run knows it. A reference to another item of the move is \`{ "kind": "moved", "key": "<its key>" }\`. Returns \`{ added, total }\`. ${WHO}`,
    kind: 'write',
    inputs: [MOVE, note('p_items', 'json', 'The items, as an array.')],
    result: 'json',
    pipeline: {},
    docsPage: 'lab-move-api.md',
  },
  {
    name: 'start_lab_move',
    label: 'Start a lab move',
    summary: 'Start saving a move in the background, or resume a stopped one',
    description: `Starts the move. The items are saved in the background in batches of 500, as the person who started it; one item that fails is listed with the reason and the rest carry on. Starting a stopped or finished move again tries its failed items once more. ${WHO} Sends \`lab_move.started\`.`,
    kind: 'write',
    inputs: [MOVE],
    result: 'json',
    assistant: { tool: LAB_MOVE_START_TOOL },
    pipeline: {},
    docsPage: 'lab-move-api.md',
    events: [
      {
        name: 'lab_move.started',
        family: 'administration',
        summary: 'A lab move started saving.',
        producer: {
          entityType: 'lab_move',
          operation: 'update',
          when: { key: 'effect', equals: 'started' },
        },
        notes: EVENT_NOTES,
      },
    ],
  },
  {
    name: 'run_lab_move_batch',
    label: 'Save the next batch of a lab move',
    summary: 'Save the next items of a running move now',
    description: `Saves the next items of a running move in one short transaction. The background runner does this by itself; call it to drive a move from a script or pipeline instead. Returns \`{ done, failed, remaining, status, files }\`; \`files\` is the notebooks and data files still waiting, which only the background runner brings in. ${WHO} Sends \`lab_move.progress\` about every 2,000 items and \`lab_move.finished\` at the end.`,
    kind: 'write',
    inputs: [
      MOVE,
      note(
        'p_limit',
        'int',
        'Items in this batch, 1 to 1,000. Defaults to 500.',
        false,
        true,
      ),
    ],
    result: 'json',
    pipeline: {},
    docsPage: 'lab-move-api.md',
    events: [
      {
        name: 'lab_move.progress',
        family: 'administration',
        summary: 'A running lab move saved about 2,000 more items.',
        producer: {
          entityType: 'lab_move',
          operation: 'update',
          when: { key: 'effect', equals: 'progress' },
        },
        notes: `${EVENT_NOTES} Also \`remaining\`.`,
      },
      {
        name: 'lab_move.finished',
        family: 'administration',
        summary: 'A lab move saved its last item.',
        producer: {
          entityType: 'lab_move',
          operation: 'update',
          when: { key: 'effect', equals: 'finished' },
        },
        notes: `${EVENT_NOTES} Also \`counts\` per kind (\`total\`, \`done\`, \`failed\`).`,
      },
    ],
  },
  {
    name: 'stop_lab_move',
    label: 'Stop a lab move',
    summary: 'Stop a running move after the batch it is on',
    description: `Stops a running move after its current batch. What was saved stays; \`start_lab_move\` carries on from there and \`undo_lab_move\` takes it back. ${WHO}`,
    kind: 'write',
    inputs: [MOVE],
    result: 'json',
    assistant: { tool: LAB_MOVE_STOP_TOOL },
    pipeline: {},
    docsPage: 'lab-move-api.md',
  },
  {
    name: 'undo_lab_move',
    label: 'Undo a lab move',
    summary: 'Archive what a move brought in, keeping what people have changed',
    description: `Starts taking the move back: the move becomes \`undoing\` and the background runner archives its items in short batches, newest first, so others keep working. Each item nobody has changed or used since is archived (for a notebook its experiments, for a data file its dataset), its box position freed and its old ID taken off, so a later move can bring it in again. Nothing is deleted: each item keeps its audit history. An item someone changed, or that other work links to, is kept and listed with the reason in \`get_lab_move\`, and a project with kept work in it stays. Returns \`{ status, items }\`; \`get_lab_move\` shows \`undone\` when it has finished. ${WHO} Sends \`lab_move.undone\` when it finishes.`,
    kind: 'write',
    inputs: [MOVE],
    result: 'json',
    assistant: { tool: LAB_MOVE_UNDO_TOOL },
    pipeline: {},
    docsPage: 'lab-move-api.md',
    events: [
      {
        name: 'lab_move.undone',
        family: 'administration',
        summary: 'A lab move was undone.',
        producer: {
          entityType: 'lab_move',
          operation: 'update',
          when: { key: 'effect', equals: 'undone' },
        },
        notes: `${EVENT_NOTES} Also \`kept\`, how many items stayed because they were changed or used.`,
      },
    ],
  },
  {
    name: 'get_lab_move',
    label: 'See how a lab move is going',
    summary: 'A move with its counts per kind and any failed or kept items',
    description: `Returns the move with \`status\` (\`draft\`, \`running\`, \`stopped\`, \`done\` or \`undone\`), \`counts\` per kind (\`total\`, \`done\`, \`failed\`, \`pending\`, \`undone\`, \`kept\`), up to 500 \`failed\` items with their \`error\`, and up to 500 \`kept\` items. ${WHO} Changes nothing.`,
    kind: 'read',
    inputs: [
      note(
        'p_move_id',
        'uuid',
        'The move, from `create_lab_move`. Leave out for the latest move.',
        false,
        true,
      ),
    ],
    result: 'json',
    assistant: {
      tool: LAB_MOVE_GET_TOOL,
      presentation: 'answer',
      vocabulary: 'read',
    },
    pipeline: {},
    docsPage: 'lab-move-api.md',
  },
  {
    name: 'lab_move_already_in',
    label: 'What is already moved in',
    summary:
      'What earlier moves and the lab already hold, so a re-run skips it',
    description: `Returns \`[{ key, target }]\`: what a new move's rows may already be. \`key\` is \`<kind>:id:<old id>\` for anything an earlier move saved with an old ID; \`<kind>:name:<name>\` for a project, sample, material or registry entry without one that an earlier move from the same \`p_source\` saved; \`people:email:<email>\` or \`people:name:<name>\` for a member or a person an earlier move named; and \`<kind>:file:<name>:<sha256>\` for a notebook or data file an earlier move brought in. Values are in lower case with spaces for dashes and underscores. \`target\` is \`{ kind: "existing", id, label }\` or, for a person without an account, \`{ kind: "former-member", label }\`. A key with more than one target can't be told apart, so the check asks. ${WHO} Changes nothing.`,
    kind: 'read',
    inputs: [
      note(
        'p_source',
        'text',
        'The old system, as given to `create_lab_move`. Names match only items moved in from it.',
        false,
        true,
      ),
      note(
        'p_kinds',
        'text[]',
        'Only these kinds. Leave out for all.',
        false,
        true,
      ),
    ],
    result: 'json',
    pipeline: {},
    docsPage: 'lab-move-api.md',
  },
])
