import { defineOperations, input } from '#/lib/operations/descriptor'
import type { OperationInput } from '#/lib/operations/descriptor'

export const DATA_CHECK_REPORT_TOOL = 'sheetbase.data_check.report'
export const DATA_CHECK_FIX_TOOL = 'sheetbase.data_check.fix'
export const DATA_CHECK_UNDO_TOOL = 'sheetbase.data_check.undo'
export const DATA_CHECK_DISMISS_TOOL = 'sheetbase.data_check.dismiss'
export const DATA_CHECK_RESTORE_TOOL = 'sheetbase.data_check.restore'

const note = (
  name: string,
  type: OperationInput['type'],
  description: string,
  required = true,
): OperationInput => ({ ...input(name, type, required), description })

const DOCS = 'data-check-api.md'

const CHECK = () =>
  note(
    'p_check',
    'text',
    'Which check: `unit_in_name` (a unit written only in a number field’s name) `no_description` (a field that never says what it means) or `text_should_link` (a text field named after a record type, such as `Sample`).',
  )

const FIELD = () =>
  note(
    'p_subject_id',
    'uuid',
    'The field or dataset column the finding is about: its `subject_id` in the report.',
  )

export const DATA_CHECK_OPERATIONS = defineOperations([
  {
    name: 'data_check_report',
    label: 'Check the lab’s setup for good data',
    summary: 'What a lab could set up better in its record fields',
    description:
      'Looks at every record field and dataset column in use and lists what could be better for the data: a unit that sits only in a number field’s name (`IC50 (nM)`), a field that never says what it means, and a text field named after a record type that could be a link. Each finding names its field and record type, says what is wrong in a line, and carries a `suggestion` (the unit, a starting description, or the record type to link to) that the matching fix would write. `subject_kind` says whether it is a `model_field` or a `dataset_column`. A finding whose fix already waits in a draft version of its record type has `draft_version` set; one someone dismissed has `dismissed: true`. `open` counts the findings still to look at, `in_draft` those waiting for a draft to be published, `dismissed` the dismissed ones, and `summary` the fields checked, how many numbers have a unit and how many fields have a description. Changes nothing.',
    kind: 'read',
    scope: 'lab:read',
    inputs: [],
    result: 'json',
    assistant: {
      tool: DATA_CHECK_REPORT_TOOL,
      presentation: 'answer',
      vocabulary: 'read',
    },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'apply_data_check_fix',
    label: 'Fix a finding of the data check',
    summary: 'Fix one finding: set a unit or a description',
    description:
      'Fixes one finding. `unit_in_name` sets the field’s unit (`p_value` or, if left out, the unit written in its name); `no_description` sets its description to `p_value`; `text_should_link` adds a link field beside the text field, to the record type in `p_value` or the one in its name, and leaves the text and its values alone. It only fills in what is empty: a unit or description someone wrote is never replaced, and no stored value changes. A built-in kind such as a sample changes at once. A record type the lab made, or a dataset schema, changes only in a draft version (`model_version` says which), because publishing a version is a review step that is never skipped; publish it from the record type’s page. Returns the fix with the `before` and `after`; give its `id` to `undo_data_check_fix` to put it back. Needs to edit the schema. Sends `data_check.fixed`.',
    kind: 'write',
    scope: 'schema:write',
    inputs: [
      CHECK(),
      FIELD(),
      note(
        'p_value',
        'text',
        'The unit to set, or the description to write. Optional for `unit_in_name` and `text_should_link`, required for `no_description`.',
        false,
      ),
    ],
    result: 'row:data_check_fixes',
    assistant: { tool: DATA_CHECK_FIX_TOOL },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'undo_data_check_fix',
    label: 'Undo a fix of the data check',
    summary: 'Put a fixed field back as it was',
    description:
      'Puts a field back as it was before a fix, in the same draft if it is still open, or in a new draft if the fix was published since. Refused if the fix was already undone, or if the unit or description was changed since, so later work is not lost. Needs to edit the schema. Returns the fix. Sends `data_check.fix_undone`.',
    kind: 'write',
    scope: 'schema:write',
    inputs: [note('p_fix_id', 'uuid', 'The fix, from `data_check_fixes`.')],
    result: 'row:data_check_fixes',
    assistant: { tool: DATA_CHECK_UNDO_TOOL },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'dismiss_data_check',
    label: 'Dismiss a finding of the data check',
    summary: 'Leave a finding as it is, for good',
    description:
      'Keeps a finding quiet because the lab means it that way. It stays dismissed until `restore_data_check`. Asking again for one already dismissed changes nothing. Needs to edit the schema. Returns the dismissal. Sends `data_check.dismissed`.',
    kind: 'write',
    scope: 'schema:write',
    inputs: [CHECK(), FIELD()],
    result: 'row:data_check_dismissals',
    assistant: { tool: DATA_CHECK_DISMISS_TOOL },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'restore_data_check',
    label: 'Bring a dismissed finding back',
    summary: 'Show a dismissed finding again',
    description:
      'Brings a dismissed finding back into the report. Refused if it was not dismissed. Needs to edit the schema. Returns the dismissal. Sends `data_check.restored`.',
    kind: 'write',
    scope: 'schema:write',
    inputs: [CHECK(), FIELD()],
    result: 'row:data_check_dismissals',
    assistant: { tool: DATA_CHECK_RESTORE_TOOL },
    pipeline: {},
    docsPage: DOCS,
  },
])
