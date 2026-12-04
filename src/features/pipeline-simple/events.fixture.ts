export const PIPELINE_SIMPLE_EVENT_FIXTURES: ReadonlyArray<{
  name: string
  entityType: string
  operation: string
  payload: Record<string, never>
}> = [
  {
    name: 'pipeline.inbox_item.created',
    entityType: 'pipeline_inbox_item',
    operation: 'create',
    payload: {},
  },
]
