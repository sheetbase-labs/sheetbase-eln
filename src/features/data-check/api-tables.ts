import type { LabTable } from '#/lib/lab-api-surface'

export const DATA_CHECK_LAB_TABLES = {
  data_check_fixes: {
    summary:
      'Fixes made from the data check, each with the values `before` and `after` so it can be undone. `check_key` is `unit_in_name` or `no_description`; `subject_id` is the record field. `model_version` is the draft version of a record type the lab made that holds the change. `undone_at` is set once it was undone. Make one with `apply_data_check_fix` and undo it with `undo_data_check_fix`.',
    scope: 'lab:read',
    columns: [
      ['id', 'uuid', 1],
      ['workspace_id', 'uuid', 1],
      ['check_key', 'text', 1],
      ['subject_id', 'uuid', 1],
      ['before', 'json', 1],
      ['after', 'json', 1],
      ['model_version', 'int', 0],
      ['applied_by_user_id', 'text', 0],
      ['applied_by_credential_id', 'uuid', 0],
      ['applied_at', 'ts', 1],
      ['undone_at', 'ts', 0],
      ['undone_by_user_id', 'text', 0],
    ],
  },
  data_check_dismissals: {
    summary:
      'Findings of the data check that someone chose to leave as they are. Change them with `dismiss_data_check` and `restore_data_check`.',
    scope: 'lab:read',
    columns: [
      ['id', 'uuid', 1],
      ['workspace_id', 'uuid', 1],
      ['check_key', 'text', 1],
      ['subject_id', 'uuid', 1],
      ['dismissed_by_user_id', 'text', 0],
      ['dismissed_by_credential_id', 'uuid', 0],
      ['created_at', 'ts', 1],
    ],
  },
} as const satisfies Readonly<Record<string, LabTable>>
