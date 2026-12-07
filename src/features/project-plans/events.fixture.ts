export const PROJECT_PLAN_EVENT_FIXTURES: ReadonlyArray<{
  name: string
  entityType: string
  operation: string
  payload: Record<string, never>
}> = [
  {
    name: 'milestone_template.created',
    entityType: 'milestone_template',
    operation: 'create',
    payload: {},
  },
  {
    name: 'milestone_template.updated',
    entityType: 'milestone_template',
    operation: 'update',
    payload: {},
  },
  {
    name: 'milestone_template.deleted',
    entityType: 'milestone_template',
    operation: 'delete',
    payload: {},
  },
  {
    name: 'milestone_template.applied',
    entityType: 'milestone_template',
    operation: 'link',
    payload: {},
  },
]
