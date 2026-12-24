# Background tasks API

A person who archives, restores, moves or assigns many records at once, or
sets a field on them, no longer waits in the browser. The request is queued
once and a background worker does it record by record, in short batches, as
that person. The lab keeps working, the person can close the tab, and the
bell shows progress, anything that failed and why, and an Undo.

Every record goes through the same function a single save uses, so the
person's permissions, record locks, workflows and the audit trail apply to
each one. A record someone else changed after the caller picked it is refused
(`stale_version`) rather than overwritten. One record that fails is listed
with a reason and the rest carry on. Tasks are private to the person who
started them; a token acts as the person it belongs to.

| Operation                   | Scope       | Does                                                         |
| --------------------------- | ----------- | ------------------------------------------------------------ |
| `start_background_task`     | `lab:write` | Queues a change for up to 50,000 records.                    |
| `run_background_task_batch` | `lab:write` | Does the next records now (the worker does this by itself).  |
| `stop_background_task`      | `lab:write` | Stops after the batch it is on.                              |
| `undo_background_task`      | `lab:write` | Puts back what a finished or stopped task changed.           |
| `retry_background_task`     | `lab:write` | Tries again the records someone else had changed first.      |
| `get_background_task`       | `lab:read`  | The task, its counts and up to 500 failed records.           |
| `list_background_tasks`     | `lab:read`  | Your running tasks and those of the last two days.           |
| `start_background_export`   | `lab:write` | Queues a project's `.eln` archive, however many experiments. |
| `report_background_export`  | `lab:write` | The worker says how many experiments it has read.            |
| `finish_background_export`  | `lab:write` | The worker stores the finished file, or why it failed.       |
| `background_export_file`    | `lab:read`  | Where a finished export's file is kept.                      |

`background_tasks` and `background_task_items` are not tables a token reads
directly; use `get_background_task` and `list_background_tasks`.

Events: `background_task.started` and `background_task.finished`.

Small changes (about 50 records or fewer) are still made straight from the
browser, one record at a time, and need none of this.

## Operations

### `start_background_task`

Archive, restore, move, assign or set a field on many records

Queues one change for up to 50,000 records and returns `{ id, total, state }` at once. A background worker then does it record by record in short batches, so the lab keeps working and nobody's saves wait. `p_kind` is `archive`, `restore`, `move_project` (`{ "project_id" }`), `assign` (`{ "assignee_user_id" }`, null clears it), `set_field` (`{ "field", "value" }`) or `move_location` (`{ "location" }`, samples only). `archive` and `restore` take an optional `{ "notes" }` for samples. `p_items` is `[{ id, version? }]`; `version` is the `metadata_version` the caller saw, and a record that has changed since is refused as `stale_version` instead of overwritten (leave it out to use the current one). Every record goes through the same function a single save uses, so locks, workflows and the audit trail apply to each. One that fails is listed with a reason and the rest carry on. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to. Sends `background_task.started`.

Scope: `lab:write`. Returns `json`.

| Parameter   | Type | Required | Notes                                                                                |
| ----------- | ---- | -------- | ------------------------------------------------------------------------------------ |
| `p_kind`    | text | yes      | `archive`, `restore`, `move_project`, `assign`, `set_field` or `move_location`.      |
| `p_items`   | json | yes      | The records, as `[{ id, version? }]`.                                                |
| `p_params`  | json | no       | What the kind needs, as above.                                                       |
| `p_subject` | text | no       | What the records are, such as `sample`, for the progress line. Defaults to `record`. |

Events:

- `background_task.started`: A bulk change was queued to run in the background.

### `run_background_task_batch`

Do the next records of a task now

Does the next records of a queued or running task in one short transaction (at most about 0.4 s of work). The background worker calls this by itself until nothing is left; call it to drive a task from a script or pipeline instead. Returns `{ id, state, total, done, failed, remaining }`. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to. Sends `background_task.finished` at the end.

Scope: `lab:write`. Returns `json`.

| Parameter   | Type | Required | Notes                                                              |
| ----------- | ---- | -------- | ------------------------------------------------------------------ |
| `p_task_id` | uuid | yes      | The task, from `start_background_task` or `list_background_tasks`. |
| `p_limit`   | int  | no       | Most records in this batch, 1 to 200. Defaults to 25.              |

Events:

- `background_task.finished`: A background task did its last record, or was stopped.

### `stop_background_task`

Stop a task after the batch it is on

Stops a queued or running task after the batch it is on. Records already changed stay changed (`undo_background_task` puts them back); the rest are left as they were. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to.

Scope: `lab:write`. Returns `json`.

| Parameter   | Type | Required | Notes                                                              |
| ----------- | ---- | -------- | ------------------------------------------------------------------ |
| `p_task_id` | uuid | yes      | The task, from `start_background_task` or `list_background_tasks`. |

### `undo_background_task`

Put back what a finished or stopped task changed

Starts a second task that puts back what the first one changed, for archive, restore, move to project, assign and set field. Each record is put back only if nobody has changed it since; one that has is refused as `stale_version` and left as it is. Moving to a storage location can't be undone this way. Returns `{ id, total, state }` of the new task. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to.

Scope: `lab:write`. Returns `json`.

| Parameter   | Type | Required | Notes                                                              |
| ----------- | ---- | -------- | ------------------------------------------------------------------ |
| `p_task_id` | uuid | yes      | The task, from `start_background_task` or `list_background_tasks`. |

### `retry_background_task`

Try again the records that were changed by someone else first

Starts a new task over the records that failed as `stale_version` (somebody changed them after the caller picked them), this time against their current version. Other failures (archived, locked, no permission) would fail again and are not included. Returns `{ id, total, state }`. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to.

Scope: `lab:write`. Returns `json`.

| Parameter   | Type | Required | Notes                                                              |
| ----------- | ---- | -------- | ------------------------------------------------------------------ |
| `p_task_id` | uuid | yes      | The task, from `start_background_task` or `list_background_tasks`. |

### `get_background_task`

A task with its counts and up to 500 failed records

Returns the task: `state` (`queued`, `running`, `stopping`, `stopped` or `done`), `total`, `done`, `failed`, `undone`, and up to 500 `failures` of `{ recordId, identifier, category, message, canRetry }`. `category` is one of `stale_version`, `invalid_state`, `locked`, `draft_only`, `permission_denied`, `not_found`, `invalid_value` or `other`. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to. Changes nothing.

Scope: `lab:read`. Returns `json`.

| Parameter   | Type | Required | Notes                                                              |
| ----------- | ---- | -------- | ------------------------------------------------------------------ |
| `p_task_id` | uuid | yes      | The task, from `start_background_task` or `list_background_tasks`. |

### `list_background_tasks`

Your running tasks and those of the last two days

Returns the caller's tasks that are still running, and those that started in the last two days, newest first, with the same fields as `get_background_task` except `failures`. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to. Changes nothing.

Scope: `lab:read`. Returns `json`.

| Parameter | Type | Required | Notes                                 |
| --------- | ---- | -------- | ------------------------------------- |
| `p_limit` | int  | no       | Most tasks, 1 to 100. Defaults to 20. |

### `start_background_export`

Export a project in the background

Queues an `.eln` archive of every live experiment in a project, however many, and returns `{ id, total, state }` at once. The background worker reads them one at a time as the person who asked, so only what they can see is exported, and keeps the file. `get_background_task` then reports `result.ready`, and the file downloads from `GET /api/background-tasks/{id}/file` (signed in as the person who started it). The project download route still refuses above 200 experiments. Sends `background_task.started`.

Scope: `lab:write`. Returns `json`.

| Parameter      | Type | Required | Notes                  |
| -------------- | ---- | -------- | ---------------------- |
| `p_project_id` | uuid | yes      | The project to export. |

### `report_background_export`

Used by the background worker while it builds an export. Records how many experiments are read and returns `{ state, done, total }`, so a stop shows up between experiments.

Scope: `lab:write`. Returns `json`.

| Parameter   | Type | Required | Notes                    |
| ----------- | ---- | -------- | ------------------------ |
| `p_task_id` | uuid | yes      | The export.              |
| `p_done`    | int  | yes      | Experiments read so far. |

### `finish_background_export`

Used by the background worker to end an export with the stored file (`p_key`, `p_name`, `p_bytes`), with an error (`p_error`), or, after a stop, with neither. Sends `background_task.finished`.

Scope: `lab:write`. Returns `json`.

| Parameter   | Type | Required | Notes                            |
| ----------- | ---- | -------- | -------------------------------- |
| `p_task_id` | uuid | yes      | The export.                      |
| `p_key`     | text | no       | Where the file is kept.          |
| `p_name`    | text | no       | The file name without extension. |
| `p_bytes`   | int  | no       | The file size in bytes.          |
| `p_error`   | text | no       | Why it failed.                   |

### `background_export_file`

Returns `{ key, name, bytes }` for a finished export. The download route uses it; people download from the bell.

Scope: `lab:read`. Returns `json`.

| Parameter   | Type | Required | Notes       |
| ----------- | ---- | -------- | ----------- |
| `p_task_id` | uuid | yes      | The export. |
