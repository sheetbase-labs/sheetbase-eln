import type { LabTable } from '#/lib/lab-api-surface'

export const RECORD_FORMULA_LAB_TABLES = {
  record_formula_results: {
    summary:
      'For each record whose type has calculated fields: `results` says, per field, whether it holds a value (`value`), is empty because an input is (`blank`) or could not be worked out (`error`, with the reason in `message`). The values themselves are in the record’s `custom_fields`, like any other field. They are worked out by the app within about half a minute of a change, so a record written through the API may show its old value until then; `computed_at` says when. Nobody writes a calculated value: define the formula on the record type (`validation.formula` of the field).',
    scope: 'lab:read',
    columns: [
      ['record_id', 'uuid', 1],
      ['workspace_id', 'uuid', 1],
      ['inputs_hash', 'text', 1],
      ['results', 'json', 1],
      ['computed_at', 'ts', 1],
    ],
  },
} as const satisfies Readonly<Record<string, LabTable>>
