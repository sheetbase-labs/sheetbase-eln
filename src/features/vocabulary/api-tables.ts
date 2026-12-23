import type { LabTable } from '#/lib/lab-api-surface'

export const VOCABULARY_LAB_TABLES = {
  workspace_units: {
    summary:
      'Units this workspace added to the built-in `lab_units`. A unit converts to its kind’s base as `value * factor / divisor`; `aliases` are other spellings. Units of the same `dimension` convert to each other. Change them with `create_workspace_unit`, `update_workspace_unit` and `delete_workspace_unit`.',
    scope: 'lab:read',
    columns: [
      ['id', 'uuid', 1],
      ['workspace_id', 'uuid', 1],
      ['symbol', 'text', 1],
      ['aliases', 'text[]', 1],
      ['dimension', 'text', 1],
      ['factor', 'num', 1],
      ['divisor', 'num', 1],
      ['ucum', 'text', 0],
      ['created_at', 'ts', 1],
      ['updated_at', 'ts', 1],
    ],
  },
  storage_unit_types: {
    summary:
      'Kinds of storage unit this workspace added to the built-in seven. `key` is what a storage unit’s `unit_type` holds; `label` is what people see.',
    scope: 'lab:read',
    columns: [
      ['id', 'uuid', 1],
      ['workspace_id', 'uuid', 1],
      ['key', 'text', 1],
      ['label', 'text', 1],
      ['created_at', 'ts', 1],
      ['updated_at', 'ts', 1],
    ],
  },
} as const satisfies Readonly<Record<string, LabTable>>
