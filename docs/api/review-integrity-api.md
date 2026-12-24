# Review integrity API

A notebook that is waiting for review is held still. Edits to its title and
details, blocks, links, sheets, tables and formulas are refused for every caller:
the app, the API, the assistant and co-editing, with error `SB096`. Comments,
suggested edits, following and handover carry on. Withdrawing the submission, or
the reviewer asking for changes, ends the hold.

Signing a review (any meaning except the author's own signature at submission) is
refused with error `SB095` if the live notebook no longer matches the version that
was submitted. The message names what moved. The author withdraws the submission
and submits again, so the version a reviewer signs is the one they read.

| What                                                  | MCP and assistant         | Python SDK                                 | Needs                 |
| ----------------------------------------------------- | ------------------------- | ------------------------------------------ | --------------------- |
| List reviewed notebooks that changed after submission | `sheetbase.reviews.moved` | `client.rpc.reviewed_records_that_moved()` | `reviews:read`, admin |

The action is `reviewed_records_that_moved`, also on
`POST /api/db/rpc/reviewed_records_that_moved`. It returns `{ count, records }`.
Each record has `record_id`, `identifier`, `title`, `state` (`submitted` or
`approved`), `revision_id` and `differences`. It only reads: no record, signature
or revision is changed. In the assistant it is an answer.
