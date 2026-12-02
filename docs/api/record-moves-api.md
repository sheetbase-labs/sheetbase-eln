# Moving records by workflow

Every record that follows a [workflow](record-workflows-api.md) moves with one
call, `move_record`, whoever makes the move: a person, a token, an MCP client,
the assistant, an agent or a pipeline step. The rules are the workflow's, so
the same refusal reaches every one of them.

## `move_record`

`POST /rest/v1/rpc/move_record` with the `projects:write` scope.

```json
{
  "p_record_id": "5d0c…",
  "p_to_status": "in_progress",
  "p_expected_metadata_version": 7,
  "p_reason": "Reagent arrived"
}
```

| Argument                      | Meaning                                                          |
| ----------------------------- | ---------------------------------------------------------------- |
| `p_record_id`                 | The record (`records.id`)                                        |
| `p_to_status`                 | The `key` of a status in the record's workflow                   |
| `p_expected_metadata_version` | The `metadata_version` you last read; a stale one is refused     |
| `p_reason`                    | Why, in a sentence. Required to move back to an earlier category |

Returns the record. Read the statuses first with `record_workflow`.

### What a move may do

A lab's own workflow lets a record move to **any** of its statuses (there are
no drawn transitions), with these rules:

| Rule                  | What it does                                                                                              |
| --------------------- | --------------------------------------------------------------------------------------------------------- |
| `setBy` statuses      | A status a review, a return, an approval or a signature sets cannot be moved to by hand (`SB116`)         |
| `needsReview`         | A `done` status is reached only through the review's approval (`SB116`)                                   |
| `reasonWhenBackwards` | Moving to an earlier category (for example `done` → `active`) needs `p_reason` (`22023`)                  |
| `requiredFields`      | The fields must have a value before a record leaves `not_started` (`SB111`)                               |
| `movedBy`             | With `owner_assignee`, only the record's author, its assignee or a workflow manager may move it (`42501`) |
| signed records        | A record signed through a review (`locked_at`) stays locked; amend it to change it (`SB112`)              |

Built-in workflows keep the moves Sheetbase has always had. An experiment moves
along its fixed transitions (`set_experiment_status` and `start_experiment`
still work as before), a protocol or notebook template along its list
(`transition_record_status`), and in a regulated lab an experiment finishes
only through review. Once a lab writes its own workflow for a kind, those
functions apply the lab's rules instead.

Samples, materials and files keep their own states and are refused with `22023`.

## `record.status_changed`

Sent for every status change of a record that follows a workflow, however it
was made. It replaces `record.updated` for that change.

```json
{
  "type": "record.status_changed",
  "data": {
    "recordId": "5d0c…",
    "kind": "experiment",
    "status": "in_progress",
    "category": "active",
    "fromStatus": "on_hold",
    "fromCategory": "active",
    "reason": "Reagent arrived",
    "workflowSource": "kind"
  }
}
```

`category` is one of `not_started`, `active`, `in_review`, `done`, `cancelled`:
filter on it rather than on a status key, because a lab names its own statuses.
`workflowSource` is `kind`, `workspace` or `built_in`. A pipeline may start on
this event.

## Everywhere else

- **MCP:** `sheetbase.lab.act` runs `move_record`.
- **Assistant:** `sheetbase.record.move` proposes a card; pressing it calls
  `move_record` as the person.
- **Pipelines:** the `move_record` action moves a record inside a run, and
  `record.status_changed` can start one.
- **SDKs:** `client.records.move(record_id, to_status, expected_metadata_version, reason=...)`
  in Python and `client.records.move(recordId, toStatus, expectedMetadataVersion, { reason })`
  in TypeScript return the record.
