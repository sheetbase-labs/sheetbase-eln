import type { LabTable } from '#/lib/lab-api-surface'

/** A workspace's own workflows and their statuses, readable with `lab:read`. */
export const RECORD_WORKFLOW_LAB_TABLES = {
  record_workflows: {
    summary:
      'A workflow a kind of record follows: its rules. `kind` is the record kind, or null for the workspace default that kinds without their own follow. A kind with no row here and no workspace default follows its built-in workflow; read the resolved one with `record_workflow`. `preset` is `simple`, `reviewed`, `regulated` or `custom`; `moved_by` is `editors` or `owner_assignee`.',
    columns: [
      ['id', 'uuid', 1],
      ['workspace_id', 'uuid', 1],
      ['kind', 'text', 0],
      ['preset', 'text', 1],
      ['needs_review', 'bool', 1],
      ['needs_signature', 'bool', 1],
      ['reason_when_backwards', 'bool', 1],
      ['required_fields', 'text[]', 1],
      ['moved_by', 'text', 1],
      ['version', 'int', 1],
      ['created_by_user_id', 'text', 0],
      ['updated_by_user_id', 'text', 0],
      ['created_at', 'ts', 1],
      ['updated_at', 'ts', 1],
    ],
  },
  record_workflow_statuses: {
    summary:
      'A status in a workflow, in order. `key` is what records store in `status`; `label` is the word people see. `category` is `not_started`, `active`, `in_review`, `done` or `cancelled`. `is_initial` marks where new records start; `set_by` (`review`, `return`, `approval`, `signature`) means only that event puts a record there.',
    columns: [
      ['id', 'uuid', 1],
      ['workspace_id', 'uuid', 1],
      ['workflow_id', 'uuid', 1],
      ['key', 'text', 1],
      ['label', 'text', 1],
      ['category', 'text', 1],
      ['position', 'int', 1],
      ['is_initial', 'bool', 1],
      ['set_by', 'text', 0],
    ],
  },
} satisfies Record<string, LabTable>
