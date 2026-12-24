import { defineOperations } from '#/lib/operations/descriptor'

export const REVIEW_MOVED_TOOL = 'sheetbase.reviews.moved'

export const REVIEW_INTEGRITY_OPERATIONS = defineOperations([
  {
    name: 'reviewed_records_that_moved',
    label: 'Find reviewed notebooks that changed after submission',
    summary:
      'Reviewed notebooks whose live content no longer matches what was submitted',
    description:
      'Needs workspace admin. Lists each notebook whose submission is waiting for a decision, or was approved, and whose live content (title and details, blocks, links, sheets, tables, formulas) no longer matches the version that was submitted. Returns `{ count, records }`: each record has `record_id`, `identifier`, `title`, `state` (`submitted` or `approved`), `revision_id` and `differences`, the parts that differ in plain words. A notebook waiting for review is now held still, and signing is refused when the live notebook has moved (error `SB095`), so a record listed here was changed before that rule or by a path it does not cover. Changes nothing: no record, signature or revision is touched.',
    kind: 'read',
    scope: 'reviews:read',
    inputs: [],
    result: 'json',
    assistant: {
      tool: REVIEW_MOVED_TOOL,
      presentation: 'answer',
      vocabulary: 'read',
    },
    pipeline: {},
    docsPage: 'review-integrity-api.md',
  },
])
