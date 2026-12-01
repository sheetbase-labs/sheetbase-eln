# Record workflows API

Each kind of record (experiments, reports, protocols, record models …) moves
through a workflow: an ordered list of statuses, each in one of five fixed
categories, and the rules that apply before a record is done. A lab names its
own statuses, so read the **category** when you need to know what a status
means. Never compare against a key such as `approved`.

| Category      | Means                        |
| ------------- | ---------------------------- |
| `not_started` | Planned, not begun           |
| `active`      | Being worked on              |
| `in_review`   | Waiting on someone else      |
| `done`        | Finished                     |
| `cancelled`   | Stopped, kept for the record |

Samples, materials and files have no workflow. Their status describes the
stock or the file (`available`, `quarantined`, `consumed` …), and other rules
depend on it.

A kind follows its own workflow when it has one, else the workspace default,
else the built-in workflow for that kind. The built-in workflows are the
statuses Sheetbase has always used, so a workspace that never changed anything
reads exactly what it had before.

Reading needs `lab:read` (see [lab-api.md](lab-api.md) for scopes and tokens).
Nothing here changes data and nothing here sends webhook events.

## `record_workflow`

`POST /rest/v1/rpc/record_workflow` with `{ "p_kind": "experiment" }`.

Returns the workflow the kind follows in the workspace:

```json
{
  "id": null,
  "kind": "experiment",
  "source": "built_in",
  "preset": "reviewed",
  "needsReview": false,
  "needsSignature": false,
  "reasonWhenBackwards": true,
  "requiredFields": [],
  "movedBy": "editors",
  "version": 0,
  "canManage": false,
  "statuses": [
    {
      "key": "draft",
      "label": "Draft",
      "category": "not_started",
      "position": 0,
      "isInitial": true,
      "setBy": null
    },
    {
      "key": "in_progress",
      "label": "In progress",
      "category": "active",
      "position": 1,
      "isInitial": false,
      "setBy": null
    },
    {
      "key": "in_review",
      "label": "In review",
      "category": "in_review",
      "position": 4,
      "isInitial": false,
      "setBy": "review"
    },
    {
      "key": "approved",
      "label": "Approved",
      "category": "done",
      "position": 5,
      "isInitial": false,
      "setBy": "approval"
    }
  ]
}
```

| Field                 | Meaning                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------ |
| `source`              | `kind` (its own workflow), `workspace` (the workspace default) or `built_in`               |
| `preset`              | What it was started from: `simple`, `reviewed`, `regulated` or `custom`                    |
| `needsReview`         | Only an approval reaches a `done` status                                                   |
| `needsSignature`      | The approval is signed, and signing locks the record                                       |
| `reasonWhenBackwards` | A move to an earlier category asks why                                                     |
| `requiredFields`      | Fields that must have a value before a record leaves `not_started`                         |
| `movedBy`             | `editors` (project editors) or `owner_assignee`                                            |
| `canManage`           | Whether the caller may change this workflow (the Workflows settings area, set per role)    |
| `statuses[].key`      | What records store in `status`                                                             |
| `statuses[].setBy`    | `review`, `return`, `approval` or `signature`: only that event puts a record in the status |

It refuses a kind with no workflow (`sample`, `material`, `file`) and a kind
the workspace does not have, with `22023`.

## A record's category

Records carry a computed `status_category`. Ask for it in a select and filter
on it like any column:

```
GET /rest/v1/records?select=identifier,status,status_category&status_category=eq.in_review
```

A status the workflow no longer lists (a record kept its key after the status
was removed) takes the built-in meaning of its key, else `active`. Samples,
materials and files read `null`.

## Tables

`record_workflows` and `record_workflow_statuses` hold the workflows a
workspace has saved. A kind with no row follows the workspace default (the row
with `kind` null), else its built-in workflow, which has no rows. Read the
resolved workflow with `record_workflow`.

## Who may change a workflow

Changing workflows is the **Workflows** settings area. Owners and admins
manage it. Every other role has no access until an owner grants it under
Settings → Members and roles → Roles and permissions. The database checks the
area on every change, whichever way the change arrives.

## Everywhere else

- **MCP:** `sheetbase.lab.act` runs `record_workflow`. `sheetbase.canonical.read`
  reads both tables.
- **Assistant:** `sheetbase.record_workflow.read` answers what a status means
  and what it takes to finish a record.
- **Pipelines:** the `record_workflow` action reads a workflow inside a run.
- **SDKs:** the Python and TypeScript SDKs call `record_workflow` like any lab
  action.
