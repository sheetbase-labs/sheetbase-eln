# Project plans API

A project's plan is its **phases** and the **milestones** in them, shown on
the project's Milestones timeline. Phases are `study_workstreams` rows with a
`project_id` (the study planner shows the same rows as lanes); milestones are
`study_tasks` with `task_type` `milestone`. Create a phase with
`create_study_workstream` and a milestone with `create_study_task`
([planner-api.md](planner-api.md)); this page covers changing phases and the
workspace's **milestone templates**.

A milestone template is a reusable plan: phases, and milestones due a number
of days after a start date, each with its client visibility and conditions.
People manage them under Settings → Lab → Milestone templates, save a
project's plan as one from its timeline ("Save as template…"), and start a
project from one ("Start from a template…").

## Tables

`milestone_templates` (`lab:read`) lists the workspace's templates: `id`,
`name`, `description`, `phases` (`[{"name", "color"}]` in timeline order),
`milestones` (`[{"title", "offsetDays", "phase", "clientVisible",
"description", "conditions"}]`, conditions as names), `version`, and who made and last
changed it, when.

## Who may change them

Anyone who can write in the workspace may make, change, delete and apply
templates. Changing a project's phases, or applying a template to it, needs
edit access to the project. A token acts as the person it belongs to.

## Operations

### `update_study_workstream`

Rename or recolour a phase

Changes a phase of a project plan (a `study_workstreams` row, also a lane of the study planner): its name, unique within the project, or its colour (an empty colour clears it). Leave a field out to keep it. Needs to edit the project. Returns the phase. Sends `study.workstream.updated`.

Scope: `projects:write`. Returns `row:study_workstreams`.

| Parameter         | Type | Required | Notes                                               |
| ----------------- | ---- | -------- | --------------------------------------------------- |
| `p_workstream_id` | uuid | yes      | The phase (`study_workstreams.id`).                 |
| `p_name`          | text | no       | The new name, 1 to 200 characters.                  |
| `p_color`         | text | no       | A colour such as `#2f6fd0`; an empty one clears it. |

### `reorder_study_workstreams`

Put a project’s phases in order

Sets the order of a project’s phases on its timeline. The phases listed come first, in the order given; any left out keep their order after them. Every phase listed must belong to the project. Needs to edit the project. Returns how many phases moved. Sends `study.workstream.updated` for each.

Scope: `projects:write`. Returns `json`.

| Parameter          | Type   | Required | Notes                      |
| ------------------ | ------ | -------- | -------------------------- |
| `p_project_id`     | uuid   | yes      | The project.               |
| `p_workstream_ids` | uuid[] | yes      | The phases, first to last. |

### `delete_study_workstream`

Delete a phase

Deletes a phase of a project plan. Its milestones and tasks stay, without a phase. Needs to edit the project. Returns the phase’s id, name, project and `tasksKept`. Sends `study.workstream.deleted`.

Scope: `projects:write`. Returns `json`.

| Parameter         | Type | Required | Notes      |
| ----------------- | ---- | -------- | ---------- |
| `p_workstream_id` | uuid | yes      | The phase. |

### `create_milestone_template`

Make a milestone template

Saves a plan the workspace can start projects from: phases, and milestones due a number of days after a start date, each with its client visibility and conditions. Names are unique in the workspace. Anyone who can write in the workspace may do it. A token acts as the person it belongs to. Returns the template. Sends `milestone_template.created`.

Scope: `projects:write`. Returns `row:milestone_templates`.

| Parameter        | Type | Required | Notes                                                                                                                                                                                                                                                                                                                    |
| ---------------- | ---- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `p_workspace_id` | uuid | yes      | Your workspace id.                                                                                                                                                                                                                                                                                                       |
| `p_name`         | text | yes      | The template’s name, 1 to 120 characters.                                                                                                                                                                                                                                                                                |
| `p_milestones`   | json | yes      | The milestones: `[{"title", "offsetDays", "phase"?, "clientVisible"?, "description"?, "conditions"?}]`. `offsetDays` is the whole number of days after the start date it is due (0 to 3650); `phase` is the name of one of the phases, or null; `conditions` are the names of what must be met. At least 1, at most 200. |
| `p_phases`       | json | no       | The phases in timeline order: `[{"name", "color"?}]`, or names alone (`["Upstream", "Downstream"]`). At most 50, names unique.                                                                                                                                                                                           |
| `p_description`  | text | no       | What the plan is for, at most 2000 characters.                                                                                                                                                                                                                                                                           |

Events:

- `milestone_template.created`: A milestone template was made.
- `milestone_template.updated`: A milestone template was changed.
- `milestone_template.deleted`: A milestone template was deleted.

### `update_milestone_template`

Change a milestone template

Changes a template’s name, description, phases or milestones. Leave a field out to keep it; an empty description clears it. Phases and milestones are replaced whole, and every milestone’s phase must still be one of the phases. Plans already made from it do not change. Anyone who can write in the workspace may do it. A token acts as the person it belongs to. Returns the template. Sends `milestone_template.updated`.

Scope: `projects:write`. Returns `row:milestone_templates`.

| Parameter            | Type | Required | Notes                                                                                                                                                                                                                                                                                                                    |
| -------------------- | ---- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `p_template_id`      | uuid | yes      | The template.                                                                                                                                                                                                                                                                                                            |
| `p_expected_version` | int  | yes      | The template’s `version` as you read it. A change made since is refused instead of overwritten.                                                                                                                                                                                                                          |
| `p_name`             | text | no       | The new name.                                                                                                                                                                                                                                                                                                            |
| `p_description`      | text | no       | The new description.                                                                                                                                                                                                                                                                                                     |
| `p_phases`           | json | no       | The phases in timeline order: `[{"name", "color"?}]`, or names alone (`["Upstream", "Downstream"]`). At most 50, names unique.                                                                                                                                                                                           |
| `p_milestones`       | json | no       | The milestones: `[{"title", "offsetDays", "phase"?, "clientVisible"?, "description"?, "conditions"?}]`. `offsetDays` is the whole number of days after the start date it is due (0 to 3650); `phase` is the name of one of the phases, or null; `conditions` are the names of what must be met. At least 1, at most 200. |

### `delete_milestone_template`

Delete a milestone template

Deletes a template. Plans already made from it stay as they are. Anyone who can write in the workspace may do it. A token acts as the person it belongs to. Sends `milestone_template.deleted`.

Scope: `projects:write`. Returns `json`.

| Parameter       | Type | Required | Notes         |
| --------------- | ---- | -------- | ------------- |
| `p_template_id` | uuid | yes      | The template. |

### `save_project_plan_as_milestone_template`

Save a project’s plan as a milestone template

Makes a template from a project’s plan: all its phases in order, and each milestone with the days after the plan’s first milestone, its client visibility and its conditions. Dates, completion, records and evidence are not kept. Needs to see the project. Anyone who can write in the workspace may do it. A token acts as the person it belongs to. Returns the template. Sends `milestone_template.created`.

Scope: `projects:write`. Returns `row:milestone_templates`.

| Parameter       | Type | Required | Notes                                          |
| --------------- | ---- | -------- | ---------------------------------------------- |
| `p_project_id`  | uuid | yes      | The project whose plan is saved.               |
| `p_name`        | text | yes      | The template’s name, 1 to 120 characters.      |
| `p_description` | text | no       | What the plan is for, at most 2000 characters. |

### `apply_milestone_template`

Add a milestone template’s plan to a project

Adds a template’s phases and milestones to a project. A phase the project already has (same name) is reused; the others are added after its phases. Each milestone is due the start date plus its `offsetDays`, not started, shared with the client when the template says so, with its conditions planned. Milestones already in the project stay. Needs to edit the project. Returns the counts of what was added (`phases`, `phasesReused`, `milestones`, `conditions`). Sends `milestone_template.applied`, and `study.task.created` for each milestone.

Scope: `projects:write`. Returns `json`.

| Parameter       | Type | Required | Notes                               |
| --------------- | ---- | -------- | ----------------------------------- |
| `p_project_id`  | uuid | yes      | The project the plan goes into.     |
| `p_template_id` | uuid | yes      | The template.                       |
| `p_start_date`  | date | yes      | The day the plan starts (offset 0). |

Events:

- `milestone_template.applied`: A milestone template’s plan was added to a project.

## Everywhere else

- **MCP:** `sheetbase.lab.act` runs every operation on this page.
  `sheetbase.canonical.read` reads `milestone_templates`.
- **Assistant:** `sheetbase.milestone_template.read` lists the templates.
  Changes are confirm cards: `sheetbase.project.phase_update`,
  `sheetbase.project.phase_reorder`, `sheetbase.project.phase_delete`,
  `sheetbase.milestone_template.create`, `sheetbase.milestone_template.update`,
  `sheetbase.milestone_template.delete`, `sheetbase.milestone_template.save_plan`
  and `sheetbase.milestone_template.apply`.
- **Pipelines:** every operation on this page is a pipeline action; the four
  `milestone_template.*` events and `study.workstream.*` can start a pipeline.
- **Webhooks:** `milestone_template.created`, `.updated`, `.deleted` and
  `.applied`, and `study.workstream.created`, `.updated` and `.deleted`. See
  [event-catalogue.md](event-catalogue.md).
- **Python SDK:** `client.rpc.apply_milestone_template(project_id=...,
template_id=..., start_date="2027-01-04")` and the same for each operation;
  `client.tables.milestone_templates` reads the table.
