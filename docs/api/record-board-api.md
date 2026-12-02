# Record board API

Every record list can show its records as a board: one column per status of the
kind's [workflow](record-workflows-api.md), in category order, each with the
records standing there. `record_board` is that read, for tokens, MCP clients,
the assistant and pipeline steps. A person drags a card to another column; a
token moves the same record with [`move_record`](record-moves-api.md).

## `record_board`

`POST /rest/v1/rpc/record_board` with the `lab:read` scope.

```json
{ "p_kind": "experiment", "p_project_id": null, "p_limit": 25 }
```

| Argument       | Meaning                                                                        |
| -------------- | ------------------------------------------------------------------------------ |
| `p_kind`       | The record kind, such as `experiment`, `report` or a record model key          |
| `p_project_id` | Only the records of this project (optional)                                    |
| `p_limit`      | Records returned in each column, newest first: 1 to 100, default 25 (optional) |

Returns the columns in category order (`not_started`, `active`, `in_review`,
`done`, `cancelled`), each in the workflow's own order:

```json
{
  "kind": "experiment",
  "source": "built_in",
  "columns": [
    {
      "key": "in_progress",
      "label": "In progress",
      "category": "active",
      "position": 1,
      "setBy": null,
      "inWorkflow": true,
      "count": 12,
      "records": [
        {
          "id": "5d0c…",
          "identifier": "EXP-0141",
          "title": "TFF diafiltration, 6 DV",
          "status": "in_progress",
          "projectId": "8b21…",
          "metadataVersion": 7,
          "updatedAt": "2026-12-01T09:30:00Z",
          "locked": false
        }
      ]
    }
  ]
}
```

- `count` is every record in the column the caller may see; `records` is the
  newest `p_limit` of them.
- A record whose status the workflow no longer names (a status was removed, or
  an older record) gets a column of its own with `inWorkflow: false` and
  `position: 1000`. Move it to a status of the workflow with `move_record`.
- Archived and deleted records are left out.
- `metadataVersion` is what `move_record` asks for as
  `p_expected_metadata_version`.
- Samples, materials and files have no workflow, so no board.

Reading changes nothing and sends no webhook events. Moving a card sends
`record.status_changed` (see [event-catalogue.md](event-catalogue.md)).

## Everywhere else

- **MCP:** `sheetbase.lab.act` runs `record_board`.
- **Assistant:** `sheetbase.record_board.read` answers where records stand, what
  is in review and how many are done.
- **Pipelines:** the `record_board` action lists a kind's records by status
  inside a run.
- **SDKs:** `client.records.board(kind, project_id=..., limit=...)` in Python and
  `client.records.board(kind, { projectId, limit })` in TypeScript return the
  columns above.
- **Webhooks:** nothing new. The board is a read; moves already send
  `record.status_changed`.
