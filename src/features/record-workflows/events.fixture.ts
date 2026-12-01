/** The change the record workflow event is delivered from, pinned by the event catalogue test. */
export const RECORD_WORKFLOW_EVENT_FIXTURES: ReadonlyArray<{
  name: string
  entityType: string
  operation: string
  payload: Record<string, never>
}> = [
  {
    name: 'record_workflow.updated',
    entityType: 'record_workflow',
    operation: 'update',
    payload: {},
  },
]
