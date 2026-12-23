import { defineOperations, input } from '#/lib/operations/descriptor'
import type { OperationInput } from '#/lib/operations/descriptor'

export const PLUGIN_SETUP_LIST_TOOL = 'sheetbase.plugin_setup.list'
export const PLUGIN_SETUP_PREVIEW_TOOL = 'sheetbase.plugin_setup.preview'
export const PLUGIN_SETUP_APPLY_TOOL = 'sheetbase.plugin_setup.apply'

const note = (
  name: string,
  type: OperationInput['type'],
  description: string,
  required = true,
  nullable = false,
): OperationInput => ({ ...input(name, type, required, nullable), description })

const WHO =
  'Needs the right to manage plugins and to edit record types and sheets (owners and admins). A token acts as the person it belongs to.'

const WHAT =
  'A plugin can carry its own lab setup in `setup.json`: term lists, sheet layouts, record types, workflows, notebook templates and pipelines, in the same format as the setup file. Installing or updating the plugin never applies it.'

export const PLUGIN_SETUP_OPERATIONS = defineOperations([
  {
    name: 'list_plugin_setups',
    label: 'List plugin setups',
    summary:
      'See which installed plugins bring their own setup, and where each stands',
    description: `${WHAT} Returns one entry for each installed plugin that has a setup, with \`state\`: \`new\` (not looked at yet), \`reviewed\` (the admin has seen this version of it) or \`changed\` (the plugin was updated and its setup differs from the one last reviewed). Also \`items\` (how many things it carries), \`appliedVersion\` and \`appliedAt\`. ${WHO} Changes nothing.`,
    kind: 'read',
    scope: 'admin:read',
    inputs: [],
    result: 'json',
    assistant: {
      tool: PLUGIN_SETUP_LIST_TOOL,
      presentation: 'answer',
      vocabulary: 'read',
    },
    pipeline: {},
    docsPage: 'plugin-setup-api.md',
  },
  {
    name: 'preview_plugin_setup',
    label: 'Preview a plugin setup',
    summary: 'See what a plugin’s setup would add or change in this workspace',
    description: `${WHAT} Compares it with this workspace, item by item: \`create\` (not here yet), \`same\`, \`conflict\` (here but different; \`changes\` lists how), \`pending\` (here as a draft waiting to be published) or \`blocked\` (\`note\` says why), with the \`choices\` that may be made. Returns the plugin's entry from \`list_plugin_setups\` and \`preview\` as \`preview_lab_setup_import\` gives it. ${WHO} Changes nothing.`,
    kind: 'read',
    scope: 'admin:read',
    inputs: [note('p_extension_id', 'uuid', 'The installed plugin.')],
    result: 'json',
    assistant: {
      tool: PLUGIN_SETUP_PREVIEW_TOOL,
      presentation: 'answer',
      vocabulary: 'read',
    },
    pipeline: {},
    docsPage: 'plugin-setup-api.md',
  },
  {
    name: 'apply_plugin_setup',
    label: 'Apply a plugin setup',
    summary:
      'Add what a plugin’s setup brings, taking only what the admin chose',
    description: `${WHAT} Applies it the way \`apply_lab_setup_import\` does: items the lab lacks are created, items that differ are left alone unless \`p_decisions\` chooses otherwise, nothing is deleted, a field never changes type, and a record type is saved as a draft version when its publication needs approval. Preview first with \`preview_plugin_setup\`. Remembers which version of the setup was reviewed. Returns \`{ counts, items }\`. ${WHO} Sends \`extension.setup.applied\`.`,
    kind: 'write',
    scope: 'admin:write',
    inputs: [
      note('p_extension_id', 'uuid', 'The installed plugin.'),
      note(
        'p_decisions',
        'json',
        'What to do with each item, as `{"recordTypes/cell_line": "update"}`. Without one, new items are created and differing ones are left alone.',
        false,
        true,
      ),
    ],
    result: 'json',
    assistant: { tool: PLUGIN_SETUP_APPLY_TOOL },
    pipeline: {},
    docsPage: 'plugin-setup-api.md',
    events: [
      {
        name: 'extension.setup.applied',
        family: 'administration',
        summary: 'An administrator applied the setup a plugin brings.',
        producer: {
          entityType: 'extension',
          operation: 'update',
          when: { key: 'change', equals: 'setup_applied' },
        },
        notes:
          'Sent by `apply_plugin_setup`. Payload carries `extensionKey`, the plugin `version` and `counts` (`created`, `updated`, `same`, `skipped`, `pending`, `blocked`, `failed`). The items that changed also send their own events, such as `model.version.published`.',
      },
    ],
  },
])
