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

Planner tasks and milestones, and shipments, are not records and keep fixed
states on purpose: a task is `not_started`, `in_progress`, `review`,
`completed`, `blocked` or `cancelled`, and a shipment is `draft`,
`in_transit` or `received`. They describe the plan and the courier, not the
lab's way of working, so a lab cannot rename them.

A kind follows its own workflow when it has one, else the workspace default,
else the built-in workflow for that kind. The built-in workflows are the
statuses Sheetbase has always used, so a workspace that never changed anything
reads exactly what it had before.

Reading needs `lab:read`. Changing a workflow needs the `schema:write` scope
and the Workflows setting (see [lab-api.md](lab-api.md) for scopes and tokens).
Changes send `record_workflow.updated`.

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

## What a status means everywhere

Every screen, read and write decides by a status's **category**, never by its
key, once a lab has written its own workflow. A lab with none keeps the
built-in words exactly as before.

- **Reads** (portals, rollups, reminders, watchers, blockers, the assistant):
  `internal.status_is(workspace, kind, status, categories, built_in_keys)` is
  the one rule. A lab's own workflow decides by category; a kind with none
  decides by the built-in keys.
- **New records** start in the workflow's initial status, whichever status the
  client sent, when the workflow does not name the built-in `draft`.
- **Requests** (`decide_request`) move to the first status of the category:
  accepted to `active`, declined to `cancelled`, completed to `done`. A
  workflow that needs review refuses `completed` with `SB116`; give request
  models a workflow without review.
- **Client sharing**: only a record in a `done` status reaches a client portal,
  whatever the lab calls it. The share dialog, the client's list of records to
  share and `share_record_with_client` all decide by that category.
- **Reports** (`update_report_definition`) take the same rules as any move.
- **A direct write to the table** (`PATCH /records`) cannot set a status that
  only a review, return, approval or signature may set, cannot set a done
  status in a workflow that needs review, and cannot finish an experiment in
  a regulated lab. These are refused with `SB116`, for a person and for a
  token alike.

## Tables

`record_workflows` and `record_workflow_statuses` hold the workflows a
workspace has saved. A kind with no row follows the workspace default (the row
with `kind` null), else its built-in workflow, which has no rows. Read the
resolved workflow with `record_workflow`.

## Who may change a workflow

Changing workflows is the **Workflows** settings area. Owners and admins
manage it. Every other role has no access until an owner grants it under
Settings → Members and roles → Roles and permissions: `view` lets a role look
at workflows (`record_workflow_overview`, `record_workflow_preview`), `manage`
lets it change them. The database checks the area on every change, whichever
way the change arrives. A token acts as the person it belongs to, so it can do
what that person's role may, and no more. A role without the area does not see
Settings → Workflows either.

## `record_workflow_overview`

`POST /rest/v1/rpc/record_workflow_overview` with `{}`. Lists every kind with a
workflow and what it follows, for the left side of Settings → Workflows:

```json
{
  "level": "manage",
  "canManage": true,
  "regulatedLab": false,
  "default": null,
  "kinds": [
    {
      "kind": "experiment",
      "label": "Experiment",
      "source": "built_in",
      "preset": "reviewed",
      "statusCount": 7,
      "records": 148
    }
  ]
}
```

`default` is the workspace default workflow (same shape as `record_workflow`,
with `kind` null), or null when none is set. Needs `view` or `manage`.

## `record_workflow_preview`

`POST /rest/v1/rpc/record_workflow_preview` with
`{ "p_kind": "experiment", "p_preset": "regulated" }`. `p_kind` null is the
workspace default; leave `p_preset` out to count records only, or, for a kind with a
workflow of its own, to see what handing it back to the workspace default would
do (`workflow`, `moves` and `needsReason`).

```json
{
  "kind": "experiment",
  "preset": "regulated",
  "workflow": { "statuses": [], "needsReview": true, "needsSignature": true },
  "counts": [
    { "key": "approved", "label": "Approved", "category": "done", "count": 104 }
  ],
  "moves": [
    {
      "from": "approved",
      "fromLabel": "Approved",
      "to": "signed",
      "toLabel": "Signed",
      "count": 104
    }
  ],
  "needsReason": false
}
```

`counts` is how many records sit in each status the kind follows now. `moves`
is where records would go if the preset were applied, changing nothing.
`needsReason` is true when the change would take review or signatures away
from a lab that has them (see below).

## `save_record_workflow`

`POST /rest/v1/rpc/save_record_workflow`. Gives a kind its own workflow, or
changes it, from the whole list of statuses and the rules:

```json
{
  "p_kind": "report",
  "p_workflow": {
    "statuses": [
      { "key": "draft", "label": "Drafting", "category": "not_started" },
      { "label": "Writing up", "category": "active" },
      { "key": "published", "label": "Published", "category": "done" }
    ],
    "needsReview": false
  },
  "p_expected_version": 0,
  "p_remap": { "archived": "published" },
  "p_reason": null
}
```

- `p_kind` null saves the workspace default that kinds without their own follow.
- A status keeps its `key` (what records store); one without a `key` is new and
  gets one made from its label. The order sent is the order kept, and
  statuses sit in category order.
- Every workflow has a status in `not_started` (where new records start,
  `isInitial`, defaulting to the first) and one in `done`, between 2 and 40
  statuses, names of 1 to 60 characters.
- Rules left out keep their current value. `needsSignature` needs
  `needsReview`; `needsReview` needs a status with `setBy` `review` and one
  with `approval`; `needsSignature` one with `signature`. `requiredFields` is
  any of `assignee`, `reviewer`, `project`, `planned_end`.
- Records in a status the new workflow does not list move in the same call: to
  the status `p_remap` names (`{"old_key": "new_key"}`), else to the first
  status of the same category.
- In a workflow that needs review, an edit never takes a record to Done, into
  review or to a returned status it was not already in. A `p_remap` that names
  one, and a status that records sit in being changed to one, are refused with
  `SB116`; the default remap never picks one. Work that is already Done stays
  Done. A status set by `review` is in the In review category, one set by
  `signature` is Done, one set by `approval` is In review or Done, one set by
  `return` is Not started or Active, and new records cannot start in a status
  something sets. The same rules apply to presets, to handing a kind back to the
  default, and to what `record_workflow_preview` reports.
- `p_expected_version` is the version of the kind's own workflow you started
  from (0 when it follows the default or the built-in one); a stale one is
  refused with `40001` so two people do not overwrite each other.

It returns the workflow as `record_workflow` does, plus `recordsMoved` and
`moves` (`from`, `to`, `count`). It sends `record_workflow.updated`.

## `apply_record_workflow_preset`

`POST /rest/v1/rpc/apply_record_workflow_preset` with `p_kind`, `p_preset`
(`simple`, `reviewed` or `regulated`), and optional `p_remap` and `p_reason`.
Replaces what the kind follows with the preset and moves records as above.

| Preset      | Statuses                                                                                  |
| ----------- | ----------------------------------------------------------------------------------------- |
| `simple`    | To do, In progress, On hold, Done, Cancelled. No review.                                  |
| `reviewed`  | Draft, In progress, On hold, Changes requested, In review, Approved, Cancelled. A review. |
| `regulated` | As reviewed, but Awaiting signature then Signed (locks the record). Review and signature. |

The presets keep the keys records already use (`draft`, `in_progress`,
`in_review`, `approved`, `completed` …), so starting from one rarely moves
anything. Records that are already signed stay signed and locked.

## `remove_record_workflow`

`POST /rest/v1/rpc/remove_record_workflow` with `p_kind` and optional
`p_remap` and `p_reason`. Drops the kind's own workflow so it follows the
workspace default (or the built-in one), moving records as above. The
workspace default itself is replaced, not removed.

## Turning off review or signatures in a regulated lab

Taking protection away is guarded: when a change turns off a signature the
workflow had, or turns off review in a regulated lab, only an **admin or
owner acting in the app** may do it, with a `p_reason` of at least five
characters that is written to the audit log (the `record_workflow.updated`
event carries it as `reason`, with `guarded: true`). A token or a pipeline is
refused even for an admin, and so is a role with only the Workflows setting;
they can still turn review and signatures **on**.

## `record_workflow.updated`

Sent by the three writes. The payload carries `kind` (null for the workspace
default), `preset`, `version`, `needsReview`, `needsSignature`, `recordsMoved`,
`guarded` and `reason`. See [event-catalogue.md](event-catalogue.md).

## Everywhere else

- **MCP:** `sheetbase.lab.act` runs every operation on this page.
  `sheetbase.canonical.read` reads both tables.
- **Assistant:** `sheetbase.record_workflow.read` answers what a status means
  and what it takes to finish a record. Changes are confirm cards:
  `sheetbase.record_workflow.change` (add, rename, move, remove statuses; turn
  review and signatures on or off), `sheetbase.record_workflow.preset` and
  `sheetbase.record_workflow.use_default`. The card runs the same RPC as the
  person pressing its button, so the Workflows setting and the guard above
  apply.
- **Pipelines:** `record_workflow`, `record_workflow_overview`,
  `record_workflow_preview`, `save_record_workflow`,
  `apply_record_workflow_preset` and `remove_record_workflow` are pipeline
  actions.
- **Webhooks:** `record_workflow.updated`.
- **SDKs:** `client.workflows` in both SDKs has `get(kind)`, `overview()`,
  `preview(kind, preset)`, `save(kind, workflow, ...)`, `apply_preset` /
  `applyPreset` and `remove`. Each returns the JSON above.

  ```python
  wf = client.workflows.get("report")
  client.workflows.save("report", {"statuses": [...]}, expected_version=wf["version"])
  ```

  ```ts
  const wf = await client.workflows.get('report')
  await client.workflows.save(
    'report',
    { statuses },
    { expectedVersion: wf.version },
  )
  ```
