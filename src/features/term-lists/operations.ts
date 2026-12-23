import { defineOperations, input } from '#/lib/operations/descriptor'
import type { OperationInput } from '#/lib/operations/descriptor'

export const TERM_LIST_CREATE_TOOL = 'sheetbase.term_list.create'
export const TERM_LIST_UPDATE_TOOL = 'sheetbase.term_list.update'
export const TERM_LIST_ARCHIVE_TOOL = 'sheetbase.term_list.archive'
export const TERM_LIST_FROM_FIELD_TOOL = 'sheetbase.term_list.from_field'
export const TERM_ADD_TOOL = 'sheetbase.term.add'
export const TERM_UPDATE_TOOL = 'sheetbase.term.update'
export const TERM_RETIRE_TOOL = 'sheetbase.term.retire'
export const TERM_LISTS_READ_TOOL = 'sheetbase.term_lists.read'
export const FIELD_MEANING_READ_TOOL = 'sheetbase.field_meaning.read'

const note = (
  name: string,
  type: OperationInput['type'],
  description: string,
  required = true,
  nullable = false,
): OperationInput => ({ ...input(name, type, required, nullable), description })

const workspace = (): OperationInput => ({
  ...note('p_workspace_id', 'uuid', 'Your workspace id.'),
  server: 'workspace',
})

const DOCS = 'term-lists-api.md'

const LIST_ID = () => note('p_list_id', 'uuid', 'The list, from `term_lists`.')

const TERM_ID = () =>
  note('p_term_id', 'uuid', 'The term, from `term_list_terms`.')

export const TERM_LIST_OPERATIONS = defineOperations([
  {
    name: 'create_term_list',
    label: 'Add a shared list of terms',
    summary: 'Add a lab-wide list of choices',
    description:
      'Adds a list of choices that any field can use, such as species, tissue or cell line. `p_key` is its stable id (lower-case letters, digits, `-` and `_`, starting with a letter); `p_label` is what people see. Add its terms with `add_term`. Needs to edit the schema. Returns the list. Sends `term_list.created`.',
    kind: 'write',
    scope: 'schema:write',
    inputs: [
      note('p_key', 'text', 'A stable id such as `species`.'),
      note('p_label', 'text', 'What people see, such as `Species`.'),
      note('p_description', 'text', 'What the list is for.', false),
    ],
    result: 'row:term_lists',
    assistant: { tool: TERM_LIST_CREATE_TOOL },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'update_term_list',
    label: 'Change a shared list',
    summary: 'Rename a shared list or change its description',
    description:
      'Changes the name or description of a shared list. Its key stays. Leave out what stays. Needs to edit the schema. Returns the list. Sends `term_list.updated`.',
    kind: 'write',
    scope: 'schema:write',
    inputs: [
      LIST_ID(),
      note('p_label', 'text', 'A new name.', false),
      note(
        'p_description',
        'text',
        'A new description. Empty clears it.',
        false,
      ),
    ],
    result: 'row:term_lists',
    assistant: { tool: TERM_LIST_UPDATE_TOOL },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'set_term_list_archived',
    label: 'Archive or restore a shared list',
    summary: 'Hide a shared list from new choices, or bring it back',
    description:
      'Archives a list so it is no longer offered for new fields, or restores it (`p_archived` false). Fields that already use it keep it and their values stay valid. Needs to edit the schema. Returns the list. Sends `term_list.updated`.',
    kind: 'write',
    scope: 'schema:write',
    inputs: [
      LIST_ID(),
      note(
        'p_archived',
        'bool',
        'True to archive, false to restore. Default true.',
        false,
      ),
    ],
    result: 'row:term_lists',
    assistant: { tool: TERM_LIST_ARCHIVE_TOOL },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'create_term_list_from_options',
    label: 'Make a shared list from a field’s choices',
    summary: 'Copy a choice field’s own choices into a new shared list',
    description:
      'Makes a shared list from the choices of a record field, keeping each choice’s key, name, order and whether it is retired, so no stored value changes. It does not change the field: to make the field use the list, set its choices source to `{ "kind": "vocabulary", "vocabularyId": <the list’s id> }` in a new version of its model. Once a field uses a list, its choices follow the list. Needs to edit the schema. Returns the list. Sends `term_list.created`.',
    kind: 'write',
    scope: 'schema:write',
    inputs: [
      note(
        'p_definition_id',
        'uuid',
        'The field, from `record_field_definitions`.',
      ),
      note('p_key', 'text', 'A stable id for the list, such as `species`.'),
      note('p_label', 'text', 'What people see.'),
      note('p_description', 'text', 'What the list is for.', false),
    ],
    result: 'row:term_lists',
    assistant: { tool: TERM_LIST_FROM_FIELD_TOOL },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'add_term',
    label: 'Add a term to a shared list',
    summary:
      'Add a choice to a shared list, optionally linked to a public term',
    description:
      'Adds a choice to a list. `p_key` is what records store and never changes; `p_label` is what people see. To say which public term it stands for, give `p_ontology` (a short lower-case source such as `ncbitaxon`, `uberon` or `cl`) with `p_iri` (the term’s web address) and optionally `p_short_form` (such as `NCBITaxon_9606`) and `p_ontology_label` (its name there). Source and address come together or not at all. Needs to edit the schema. Returns the term. Sends `term.added`.',
    kind: 'write',
    scope: 'schema:write',
    inputs: [
      LIST_ID(),
      note('p_key', 'text', 'What a record stores, such as `human`.'),
      note('p_label', 'text', 'What people see, such as `Human`.'),
      note('p_description', 'text', 'What the term means in this lab.', false),
      note(
        'p_ontology',
        'text',
        'The public source, such as `ncbitaxon`.',
        false,
      ),
      note(
        'p_short_form',
        'text',
        'Its id there, such as `NCBITaxon_9606`.',
        false,
      ),
      note('p_iri', 'text', 'Its web address there.', false),
      note(
        'p_ontology_label',
        'text',
        'Its name there, such as `Homo sapiens`.',
        false,
      ),
      note(
        'p_display_order',
        'int',
        'Where it sits in the list. Default last.',
        false,
      ),
    ],
    result: 'row:term_list_terms',
    assistant: { tool: TERM_ADD_TOOL },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'update_term',
    label: 'Change a term',
    summary: 'Rename a term, change its order, or link it to a public term',
    description:
      'Changes a term’s name, description, order or its public term. Leave out what stays. Its key never changes, so stored values stay valid. Give `p_ontology` with `p_iri` to link or change the public term, or `p_clear_ontology` true to remove it. Needs to edit the schema. Returns the term. Sends `term.updated`.',
    kind: 'write',
    scope: 'schema:write',
    inputs: [
      TERM_ID(),
      note('p_label', 'text', 'A new name.', false),
      note(
        'p_description',
        'text',
        'A new description. Empty clears it.',
        false,
      ),
      note('p_display_order', 'int', 'A new place in the list.', false),
      note('p_ontology', 'text', 'The public source, such as `uberon`.', false),
      note('p_short_form', 'text', 'Its id there.', false),
      note('p_iri', 'text', 'Its web address there.', false),
      note('p_ontology_label', 'text', 'Its name there.', false),
      note('p_clear_ontology', 'bool', 'True removes the public term.', false),
    ],
    result: 'row:term_list_terms',
    assistant: { tool: TERM_UPDATE_TOOL },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'set_term_retired',
    label: 'Retire or restore a term',
    summary: 'Stop offering a term for new values, or offer it again',
    description:
      'Retires a term so it is no longer offered for new values, or restores it (`p_retired` false). Records that already hold it keep it. Needs to edit the schema. Returns the term. Sends `term.updated`.',
    kind: 'write',
    scope: 'schema:write',
    inputs: [
      TERM_ID(),
      note(
        'p_retired',
        'bool',
        'True to retire, false to restore. Default true.',
        false,
      ),
    ],
    result: 'row:term_list_terms',
    assistant: { tool: TERM_RETIRE_TOOL },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'list_term_lists',
    label: 'See the shared lists',
    summary: 'Every shared term list with its terms',
    description:
      'Every shared list as `{ id, key, label, description, lifecycle, terms }`, each term as `{ key, label, description, lifecycle, ontology, shortForm, iri, ontologyLabel }`. Archived lists are left out unless `p_include_archived` is true. Changes nothing.',
    kind: 'read',
    scope: 'lab:read',
    inputs: [
      workspace(),
      note(
        'p_include_archived',
        'bool',
        'Include archived lists. Default false.',
        false,
      ),
    ],
    result: 'json',
    assistant: {
      tool: TERM_LISTS_READ_TOOL,
      presentation: 'answer',
      vocabulary: 'read',
    },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'list_field_meanings',
    label: 'See what every field means',
    summary:
      'The description, unit, shared list and public terms of every field',
    description:
      'One item per field of every record model, dataset schema and sheet definition: `{ source, sourceId, sourceLabel, fieldKey, fieldId, label, description, logicalType, unit, termList, terms, ontology }`. `unit` is `{ text, ucum, quantity }` (`ucum` is the UCUM code when the app knows one); `termList` is the shared list the field uses, if any; `terms` its choices, each with any public term; `ontology` the public terms linked to the field itself. Lakes, SQL comments, exports and the SDK read this, so a field means the same everywhere. Changes nothing.',
    kind: 'read',
    scope: 'lab:read',
    inputs: [workspace()],
    result: 'json',
    assistant: {
      tool: FIELD_MEANING_READ_TOOL,
      presentation: 'answer',
      vocabulary: 'read',
    },
    pipeline: {},
    docsPage: DOCS,
  },
])
