import type { LabTable } from '#/lib/lab-api-surface'

export const PROJECT_PLANS_LAB_TABLES = {
  milestone_templates: {
    summary:
      'Milestone templates: saved project plans. `phases` lists `{name, color?}` in timeline order; `milestones` lists `{title, offsetDays, phase, clientVisible, description?, conditions}`, due `offsetDays` after the start date. Change them with `create_milestone_template`, `update_milestone_template` and `delete_milestone_template`; add one to a project with `apply_milestone_template`.',
    columns: [
      ['id', 'uuid', 0],
      ['workspace_id', 'uuid', 1],
      ['name', 'text', 1],
      ['description', 'text', 0],
      ['phases', 'json', 1],
      ['milestones', 'json', 1],
      ['version', 'int', 1],
      ['created_by_user_id', 'text', 0],
      ['updated_by_user_id', 'text', 0],
      ['created_at', 'ts', 0],
      ['updated_at', 'ts', 0],
    ],
  },
} satisfies Record<string, LabTable>
