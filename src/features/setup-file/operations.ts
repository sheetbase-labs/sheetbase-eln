import { defineOperations, input } from '#/lib/operations/descriptor'
import type { OperationInput } from '#/lib/operations/descriptor'

export const LAB_SETUP_EXPORT_TOOL = 'sheetbase.setup.export'
export const LAB_SETUP_PREVIEW_TOOL = 'sheetbase.setup.preview'
export const LAB_SETUP_IMPORT_TOOL = 'sheetbase.setup.import'
export const LAB_SETUP_SUBMIT_TOOL = 'sheetbase.setup.submit'

const note = (
  name: string,
  type: OperationInput['type'],
  description: string,
  required = true,
  nullable = false,
): OperationInput => ({ ...input(name, type, required, nullable), description })

const WHO =
  'Needs the right to edit record types and sheets (owners and admins). A token acts as the person it belongs to.'

const FORMAT =
  'The document is `{ "format": "sheetbase-setup", "formatVersion": 1, "contents": { "termLists", "sheetLayouts", "recordTypes", "workflows", "templates", "pipelines" } }`. Every item is named by its `key`, never a database id. See the setup file format page for the shape of each item.'

export const LAB_SETUP_OPERATIONS = defineOperations([
  {
    name: 'export_lab_setup',
    label: 'Export the lab setup',
    summary:
      'Export term lists, record types, sheet layouts, workflows, templates and pipelines as one file',
    description: `Returns what the lab built on top of Sheetbase as one setup document: shared term lists, sheet layouts, record types with their fields, rules and link rules, record workflows, notebook templates and pipelines. It never includes lab data, people, secrets or connections. Save it as JSON to import into another workspace or install, or to keep a copy of the setup. ${FORMAT} ${WHO} Changes nothing.`,
    kind: 'read',
    scope: 'schema:read',
    inputs: [
      note(
        'p_sections',
        'text[]',
        'Only these sections: `termLists`, `sheetLayouts`, `recordTypes`, `workflows`, `templates`, `pipelines`. Leave out for all of them.',
        false,
        true,
      ),
    ],
    result: 'json',
    assistant: {
      tool: LAB_SETUP_EXPORT_TOOL,
      presentation: 'answer',
      vocabulary: 'read',
    },
    pipeline: {},
    docsPage: 'setup-file-api.md',
  },
  {
    name: 'preview_lab_setup_import',
    label: 'Preview a setup import',
    summary: 'See what importing a setup file would add or change',
    description: `Compares a setup document with this workspace and says, for each item, what an import would do: \`create\` (not here yet), \`same\` (already identical), \`conflict\` (here but different; \`changes\` lists how, each with the \`effect\` of taking the file: \`add\`, \`update\`, \`replace\`, \`newVersion\` or \`keep\`), \`pending\` (here as a draft waiting to be published) or \`blocked\` (\`note\` says why). \`choices\` lists what may be decided for the item. Returns \`{ ok, problem, items, counts }\`. ${FORMAT} ${WHO} Changes nothing.`,
    kind: 'read',
    scope: 'schema:read',
    inputs: [note('p_setup', 'json', 'The setup document.')],
    result: 'json',
    assistant: {
      tool: LAB_SETUP_PREVIEW_TOOL,
      presentation: 'answer',
      vocabulary: 'read',
    },
    pipeline: {},
    docsPage: 'setup-file-api.md',
  },
  {
    name: 'apply_lab_setup_import',
    label: 'Import a lab setup',
    summary:
      'Import a setup file: create what is missing, change what the admin chose',
    description: `Imports a setup document. Items the lab lacks are created; items that differ are left alone unless \`p_decisions\` chooses otherwise. Nothing is deleted, a field never changes type, and each item stands alone: one that fails is reported and does not stop the others. A record type is saved as a draft version when the lab needs its publication approved, and the result says so. Preview first with \`preview_lab_setup_import\`. \`p_decisions\` maps \`"<section>/<key>"\` to \`create\`, \`add\`, \`update\` or \`skip\` (the \`choices\` the preview gave). Returns \`{ counts, items }\` with each item's \`status\` (\`created\`, \`updated\`, \`same\`, \`skipped\`, \`pending\`, \`blocked\` or \`failed\`) and \`message\`. ${FORMAT} ${WHO} Sends \`lab_setup.imported\`.`,
    kind: 'write',
    scope: 'schema:write',
    inputs: [
      note('p_setup', 'json', 'The setup document.'),
      note(
        'p_decisions',
        'json',
        'What to do with each item, as `{"recordTypes/cell_line": "update"}`. Without one, new items are created and differing ones are left alone.',
        false,
        true,
      ),
    ],
    result: 'json',
    assistant: { tool: LAB_SETUP_IMPORT_TOOL },
    pipeline: {},
    docsPage: 'setup-file-api.md',
    events: [
      {
        name: 'lab_setup.imported',
        family: 'administration',
        summary: 'A lab setup file was imported.',
        producer: {
          entityType: 'lab_setup',
          operation: 'create',
          when: { key: 'effect', equals: 'imported' },
        },
        notes:
          'Sent by `apply_lab_setup_import` when it created or changed something. Payload carries `counts` (`created`, `updated`, `same`, `skipped`, `pending`, `blocked`, `failed`), the exporting lab’s name as `source` and the file’s `formatVersion`. The items that changed also send their own events, such as `model.version.published`.',
      },
    ],
  },
  {
    name: 'submit_lab_setup_drafts',
    label: 'Send imported drafts for approval',
    summary:
      'Ask for approval of every record type draft a setup import left waiting',
    description: `A record type from a setup file arrives as a draft version, because publishing one always needs approval. This asks the owners and reviewers to approve every such draft in one go (the person who asks cannot approve; owners and reviewers both must). Deciding and publishing stay with them in the app. When a version is published, the registry settings and rules that came with it apply at once. Returns \`{ submitted, items }\` with each record type's \`status\` (\`submitted\`, \`already waiting\` or \`failed\`). ${WHO}`,
    kind: 'write',
    scope: 'schema:write',
    inputs: [
      note(
        'p_reason',
        'text',
        'Why, shown to the approvers. Defaults to "Imported from a setup file".',
        false,
        true,
      ),
    ],
    result: 'json',
    assistant: { tool: LAB_SETUP_SUBMIT_TOOL },
    pipeline: {},
    docsPage: 'setup-file-api.md',
  },
])
