# Study milestones and results API

A study's page has a **Milestones** tab and a **Results** tab. Both are on the
API, MCP, the assistant, the Python and TypeScript SDKs and in pipelines (see
[lab-api.md](lab-api.md) for scopes and how tokens work).

## Milestones of a study

A study's milestones are planner tasks of type `milestone` that carry the
study's record id in `study_record_id`. Use the planner operations, documented
in [planner-api.md](planner-api.md):

| To                         | Call                                                                                    |
| -------------------------- | --------------------------------------------------------------------------------------- |
| Add a milestone to a study | `create_study_task` with `p_task_type: "milestone"`, `p_due_at` and `p_study_record_id` |
| Rename, mark done, reopen  | `edit_study_task` (`p_status`: `completed`, or `not_started` to reopen)                 |
| Move its date              | `move_study_task_due` (a reason is required and kept)                                   |
| Set its owner              | `set_study_task_owner`                                                                  |
| Make it wait for another   | `create_dependency`, `delete_dependency`                                                |
| Delete it                  | `delete_study_task`                                                                     |
| List a study's milestones  | `GET /api/db/study_tasks?study_record_id=eq.<id>&task_type=eq.milestone`                |
| Read late and at-risk ones | `GET /api/db/milestone_risks` (by `task_id`)                                            |

`p_study_record_id` files the task under that study. You need to edit the
study; a record that is not a study in your workspace is refused. `p_project_id`
may be left out: a study's own milestone needs no project and so does not show
on any project's Milestones page.

Events: `study.task.created`, `study.task.updated` and `study.task.deleted`
carry `studyRecordId` in their payload, so a webhook or pipeline can pick out a
study's milestones.

Over the assistant, "add a milestone to STD-0001 due 12 March" gives a card
(`sheetbase.study.task_add`, with its `study` argument); the card opens the
study's Milestones tab.

## `study_results`

`POST /api/db/rpc/study_results`, `sheetbase.lab.act` over MCP, or the
assistant's `sheetbase.study_results.read` tool ("what has STD-0001 found").
Needs the `datasets:read` scope. It only reads, so it sends no webhook events: a
new result arrives as the dataset's own row events.

A result is a dataset row whose **link column** points at one of the study's
experiments (see [record-results-api.md](record-results-api.md)).

| Argument               | Type | Notes                                                        |
| ---------------------- | ---- | ------------------------------------------------------------ |
| `p_study_record_id` \* | uuid | The study.                                                   |
| `p_include_snapshots`  | bool | Also return rows kept in dataset snapshots. Default `false`. |
| `p_limit`              | int  | Rows to return, 1 to 1000. Default 500.                      |

Returns:

```json
{
  "total": 41,
  "experiments": [
    {
      "experimentId": "…",
      "identifier": "EXP-0117",
      "title": "Ambr 250 run, first batch",
      "status": "approved",
      "total": 32
    }
  ],
  "rows": [
    {
      "experimentId": "…",
      "experimentIdentifier": "EXP-0117",
      "rowId": "…",
      "datasetDisplayId": "DS-0298",
      "tableName": "Ambr 250 daily reading",
      "values": []
    }
  ]
}
```

`total` and each experiment's `total` count every matching row; `rows` holds
the newest `p_limit` of them. Each row is the shape `record_results` returns,
plus `experimentId` and `experimentIdentifier`. You see the experiments and
datasets you may see and nothing else; a study you cannot read is refused.

Python:

```python
results = client.studies.study_results(p_study_record_id=study_id)
for experiment in results["experiments"]:
    print(experiment["identifier"], experiment["total"])
```

In a pipeline it is the action **Read every result of a study**.
