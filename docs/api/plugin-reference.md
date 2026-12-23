# Plugin reference

Written from the app by `pnpm plugins:generate`, so it matches what Sheetbase checks.
plugins-api.md explains how plugins work; this page is the lookup.
Editors can check a `plugin.json` against `sdks/plugin-python/src/sheetbase_plugin/plugin.schema.json`
(add `"$schema": "./plugin.schema.json"`, or copy the file next to it).

## Points

29 places take a plugin. Each is a list under `provides` in plugin.json.
Every entry also has `id` and `title`; a `run` is a Python function written `module:function`.

| Point                   | What it adds                                                              | Your function                                                                   | Required keys                                                                      | Optional keys                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `operations`            | Something the plugin can do: named inputs in, named outputs back.         | `fn(input) -> dict`                                                             | `id`, `title`, `description`, `access`, `inputs`, `outputs`, `run`                 | `settings`                                                                                                            |
| `analysis-kinds`        | A Python analysis with a declared result shape.                           | `fn(rows) -> rows or DataFrame`                                                 | `id`, `title`, `inputs`, `run`, `result`                                           | `description`                                                                                                         |
| `pipeline-steps`        | Combines or reshapes tables in a pipeline.                                | `fn(tables, settings) -> DataFrame`                                             | `id`, `title`, `tables`, `parameters`, `result`, `run`                             | `description`                                                                                                         |
| `calculators`           | A read-only operation shown as a form on the bench calculator.            | `fn(input) -> dict`                                                             | `id`, `title`, `description`, `inputs`, `outputs`, `run`                           |                                                                                                                       |
| `checks`                | Reads a table and answers pass, warn or fail.                             | `fn(df) -> {status, message}`                                                   | `id`, `title`, `description`, `inputs`, `run`                                      |                                                                                                                       |
| `search-providers`      | Finds records the built-in search cannot.                                 | `fn({query, documents}) -> {hits}`                                              | `id`, `title`, `description`, `types`, `run`                                       | `indexed`                                                                                                             |
| `connectors`            | Pulls data in from a host the plugin declared.                            | `run(input) -> {requests}; parse({responses, parameters}) -> rows`              | `id`, `title`, `description`, `hosts`, `settings`, `parameters`, `run`, `parse`    |                                                                                                                       |
| `publishers`            | Sends a table to another system.                                          | `run(input) -> {requests}; parse({responses, parameters}) -> {message, link}`   | `id`, `title`, `description`, `hosts`, `settings`, `parameters`, `run`, `parse`    |                                                                                                                       |
| `notification-channels` | Another way for a notification to reach a person.                         | `run({notification, destination, settings}) -> {requests}; optional parse`      | `id`, `title`, `description`, `hosts`, `settings`, `destination`, `run`            | `parse`                                                                                                               |
| `importers`             | Reads a file type Sheetbase does not, into a table.                       | `fn(content, filename) -> rows`                                                 | `id`, `title`, `description`, `extensions`, `encoding`, `run`                      |                                                                                                                       |
| `exporters`             | Writes a dataset as a file type Sheetbase does not.                       | `fn(rows, options) -> str or bytes`                                             | `id`, `title`, `description`, `extension`, `mime`, `encoding`, `parameters`, `run` |                                                                                                                       |
| `previews`              | Shows what is inside a file.                                              | `fn(content, filename) -> {kind, ...}`                                          | `id`, `title`, `description`, `extensions`, `encoding`, `run`                      |                                                                                                                       |
| `sameness-keys`         | Turns an entry into a key; the same key means the same thing.             | `fn(values) -> {key}`                                                           | `id`, `title`, `description`, `fields`, `run`                                      |                                                                                                                       |
| `event-hooks`           | Reacts to an event with notes, summaries, flags or changes.               | `fn({event, record}) -> after answer`                                           | `id`, `title`, `description`, `events`, `run`                                      |                                                                                                                       |
| `record-hooks`          | Checks, fills in or follows up a save, edit, status change or upload.     | `fn({when, timing, record, previous, changed, changes, file}) -> answer`        | `id`, `title`, `description`, `when`, `timing`, `run`                              | `kinds`, `statuses`, `file`                                                                                           |
| `instrument-parsers`    | Reads an instrument's own file into a table.                              | `fn(content, filename) -> rows`                                                 | `id`, `title`, `description`, `extensions`, `encoding`, `run`                      | `instrument`, `contains`                                                                                              |
| `label-formats`         | Lays out a label's text lines.                                            | `fn({record, kinds}) -> {lines}`                                                | `id`, `title`, `description`, `kinds`, `run`                                       |                                                                                                                       |
| `barcode-formats`       | Draws a code as bars or a grid.                                           | `fn({value}) -> {modules} or {grid}; optional parse`                            | `id`, `title`, `description`, `shape`, `run`                                       | `parse`                                                                                                               |
| `storage-rules`         | Allows, warns about or refuses moving a sample somewhere.                 | `fn({sample, to, from}) -> {status, message}`                                   | `id`, `title`, `description`, `run`                                                |                                                                                                                       |
| `blocks`                | A notebook block drawn by a Python screen or the plugin’s own page.       | `screen(payload) -> ui.screen(...)`                                             | `id`, `title`, `description`                                                       | `icon`, `screen`, `ui`                                                                                                |
| `panels`                | A tab on record pages.                                                    | `screen(payload) -> ui.screen(...)`                                             | `id`, `title`                                                                      | `models`, `screen`, `ui`                                                                                              |
| `table-cells`           | How a value is drawn in a table.                                          | `no function: data only, or a ui/ renderer`                                     | `id`, `title`, `appliesTo`                                                         | `display`, `render`                                                                                                   |
| `columns`               | A computed column with entries in its header menu.                        | `fn(rows) -> one value per row; actions fn({rows}) -> {notice, view, download}` | `id`, `title`, `value`, `run`                                                      | `description`, `models`, `display`, `inputs`, `actions`                                                               |
| `row-actions`           | An action for the chosen rows.                                            | `fn({rows}) -> {notice, view, download}`                                        | `id`, `title`, `description`, `selection`, `run`                                   | `models`, `inputs`                                                                                                    |
| `field-types`           | A type for a model field, with rules enforced on every write.             | `no function: rules the database enforces`                                      | `id`, `title`, `base`                                                              | `description`, `pattern`, `patternMessage`, `minLength`, `maxLength`, `min`, `max`, `placeholder`, `display`, `input` |
| `pages`                 | A page under Plugins in the sidebar, written in TypeScript or JavaScript. | `a ui/ page, TypeScript or JavaScript`                                          | `id`, `title`, `ui`                                                                | `description`, `icon`                                                                                                 |
| `settings-pages`        | A page in Settings for admins.                                            | `a ui/ page, TypeScript or JavaScript`                                          | `id`, `title`, `ui`                                                                | `description`, `icon`                                                                                                 |
| `dashboard-widgets`     | A card on Home.                                                           | `a ui/ page, TypeScript or JavaScript`                                          | `id`, `title`, `ui`                                                                | `description`, `icon`, `size`                                                                                         |
| `report-sections`       | A section a person adds to a report.                                      | `a ui/ page, TypeScript or JavaScript`                                          | `id`, `title`, `ui`                                                                | `description`, `icon`                                                                                                 |

## Permissions

`permissions` in plugin.json lists the scopes a plugin may use when it calls an app tool.
A call without the scope is refused with a message that names it. The scopes are:
`projects:read`, `projects:write`, `datasets:read`, `datasets:write`, `schema:read`, `schema:write`, `schema:publish`, `sheets:read`, `sheets:write`, `models:read`, `models:write`, `templates:read`, `templates:write`, `reviews:read`, `reviews:write`, `files:read`, `files:write`, `webhooks:read`, `webhooks:write`, `agent_operations:read`, `agent_operations:write`, `pipelines:read`, `pipelines:write`, `lab:read`, `lab:write`, `facility:read`, `facility:write`, `admin:read`, `admin:write`, `people:read`, `people:write`, `plugins:dev`.

### App tools

Call these with `host_call(name, arguments)` from Python or `sheetbase.host(name, arguments)` from a screen.

| Tool                                               | Needs                                                                                                                                                                                                                             |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sheetbase.admin.read`                             | `admin:read`                                                                                                                                                                                                                      |
| `sheetbase.agent.propose`                          | `agent_operations:write`                                                                                                                                                                                                          |
| `sheetbase.agent.workflow_advance`                 | `datasets:write` and `schema:write` and `agent_operations:write` and `pipelines:write`                                                                                                                                            |
| `sheetbase.agent.workflow_cancel`                  | `agent_operations:write`                                                                                                                                                                                                          |
| `sheetbase.agent.workflow_create`                  | `datasets:write` and `schema:write` and `agent_operations:write` and `pipelines:write`                                                                                                                                            |
| `sheetbase.agent.workflow_report_usage`            | `agent_operations:write`                                                                                                                                                                                                          |
| `sheetbase.canonical.read`                         | any one of `projects:read`, `datasets:read`, `schema:read`, `sheets:read`, `templates:read`, `reviews:read`, `webhooks:read`, `agent_operations:read`, `pipelines:read`, `lab:read`, `facility:read`, `admin:read`, `people:read` |
| `sheetbase.context.assemble`                       | any one of `projects:read`, `datasets:read`, `sheets:read`, `models:read`, `lab:read`                                                                                                                                             |
| `sheetbase.dataset_rows.commit`                    | `datasets:write` and `agent_operations:write`                                                                                                                                                                                     |
| `sheetbase.dataset_rows.query`                     | `datasets:read`                                                                                                                                                                                                                   |
| `sheetbase.dataset_schema.draft`                   | `schema:write` and `agent_operations:write`                                                                                                                                                                                       |
| `sheetbase.dataset_version_rows.query`             | `datasets:read`                                                                                                                                                                                                                   |
| `sheetbase.directory_sync.status`                  | `people:read`                                                                                                                                                                                                                     |
| `sheetbase.eln.import`                             | `projects:write` and `files:write`                                                                                                                                                                                                |
| `sheetbase.events.read`                            | `admin:read`                                                                                                                                                                                                                      |
| `sheetbase.file.read`                              | `files:read`                                                                                                                                                                                                                      |
| `sheetbase.file.upload`                            | `files:write`                                                                                                                                                                                                                     |
| `sheetbase.instrument_rate.set`                    | `agent_operations:write` and `facility:write`                                                                                                                                                                                     |
| `sheetbase.lab.act`                                | any one of `projects:write`, `datasets:write`, `schema:write`, `schema:publish`, `sheets:write`, `models:write`, `reviews:write`, `webhooks:write`, `pipelines:write`, `lab:read`, `lab:write`, `admin:write`                     |
| `sheetbase.lab.plan`                               | any one of `projects:write`, `datasets:write`, `schema:write`, `schema:publish`, `sheets:write`, `models:write`, `reviews:write`, `webhooks:write`, `pipelines:write`, `lab:read`, `lab:write`, `admin:write`                     |
| `sheetbase.literature.search`                      | `projects:read`                                                                                                                                                                                                                   |
| `sheetbase.model_field.activate`                   | `models:write` and `agent_operations:write`                                                                                                                                                                                       |
| `sheetbase.model_field.create`                     | `models:write` and `agent_operations:write`                                                                                                                                                                                       |
| `sheetbase.model_field.update`                     | `models:write` and `agent_operations:write`                                                                                                                                                                                       |
| `sheetbase.notebook_block.delete`                  | `projects:write` and `agent_operations:write`                                                                                                                                                                                     |
| `sheetbase.notebook_block.insert`                  | `projects:write` and `agent_operations:write`                                                                                                                                                                                     |
| `sheetbase.notebook_block.move`                    | `projects:write` and `agent_operations:write`                                                                                                                                                                                     |
| `sheetbase.notebook_block.update`                  | `projects:write` and `agent_operations:write`                                                                                                                                                                                     |
| `sheetbase.open_tables.status`                     | `admin:read`                                                                                                                                                                                                                      |
| `sheetbase.pipeline_definition.draft`              | `agent_operations:write` and `pipelines:write`                                                                                                                                                                                    |
| `sheetbase.pipeline_definition.update_draft`       | `agent_operations:write` and `pipelines:write`                                                                                                                                                                                    |
| `sheetbase.pipeline_definition.version_draft`      | `agent_operations:write` and `pipelines:write`                                                                                                                                                                                    |
| `sheetbase.plugin.search`                          | `projects:read`                                                                                                                                                                                                                   |
| `sheetbase.protocol.read`                          | `projects:read`                                                                                                                                                                                                                   |
| `sheetbase.reagent_order.mark_ordered`             | `agent_operations:write` and `facility:write`                                                                                                                                                                                     |
| `sheetbase.reagent_order.set_price`                | `agent_operations:write` and `facility:write`                                                                                                                                                                                     |
| `sheetbase.record.comment.create`                  | `projects:write` and `agent_operations:write`                                                                                                                                                                                     |
| `sheetbase.record.create`                          | `projects:write` and `agent_operations:write`                                                                                                                                                                                     |
| `sheetbase.record.custom_fields.update`            | `models:write` and `agent_operations:write`                                                                                                                                                                                       |
| `sheetbase.search`                                 | `projects:read`                                                                                                                                                                                                                   |
| `sheetbase.search.semantic`                        | `projects:read`                                                                                                                                                                                                                   |
| `sheetbase.sheet_definition.draft`                 | `schema:write` and `agent_operations:write`                                                                                                                                                                                       |
| `sheetbase.sheet_definition.update_draft`          | `schema:write` and `agent_operations:write`                                                                                                                                                                                       |
| `sheetbase.sheet_instance.archive`                 | `sheets:write` and `agent_operations:write`                                                                                                                                                                                       |
| `sheetbase.sheet_instance.create`                  | `sheets:write` and `agent_operations:write`                                                                                                                                                                                       |
| `sheetbase.sheet_instance.materialization_preview` | `sheets:read`                                                                                                                                                                                                                     |
| `sheetbase.sheet_instance.materialize`             | `sheets:write` and `agent_operations:write`                                                                                                                                                                                       |
| `sheetbase.sheet_instance.restore`                 | `sheets:write` and `agent_operations:write`                                                                                                                                                                                       |
| `sheetbase.sheet_instance.update`                  | `sheets:write` and `agent_operations:write`                                                                                                                                                                                       |
| `sheetbase.sheet_instance_rows.query`              | `sheets:read`                                                                                                                                                                                                                     |
| `sheetbase.spend.report`                           | `facility:read`                                                                                                                                                                                                                   |
| `sheetbase.stock.read`                             | `projects:read`                                                                                                                                                                                                                   |
| `sheetbase.storage.readings`                       | `lab:read`                                                                                                                                                                                                                        |
| `sheetbase.template.instantiate`                   | `projects:write` and `agent_operations:write`                                                                                                                                                                                     |
| `sheetbase.template.list`                          | `projects:read`                                                                                                                                                                                                                   |
| `sheetbase.template.upgrade`                       | `templates:write` and `agent_operations:write`                                                                                                                                                                                    |
| `sheetbase.usage.report`                           | `facility:read`                                                                                                                                                                                                                   |
| `sheetbase.workspace_ai_settings.update`           | `agent_operations:write` and `admin:write`                                                                                                                                                                                        |

### Lab actions

Through `sheetbase.lab.act`: pass `{"action": name, "arguments": {...}}`. A write asks the person first.

| Action                                       | Needs             | Changes data | What it does                                                                                   |
| -------------------------------------------- | ----------------- | ------------ | ---------------------------------------------------------------------------------------------- |
| `accept_schedule_proposal`                   | `lab:write`       | yes          | Accept a proposed schedule and book it                                                         |
| `acknowledge_qc_point`                       | `lab:write`       | yes          | Acknowledge a quality control breach                                                           |
| `activate_model_field`                       | `schema:write`    | yes          | Switch a draft field on                                                                        |
| `add_analysis_to_notebook`                   | `lab:write`       | yes          | Add a saved analysis to a notebook                                                             |
| `add_compound_lot`                           | `lab:write`       | yes          | Add a lot to a compound                                                                        |
| `add_contract_rule`                          | `lab:write`       | yes          | Add a rule to a data contract                                                                  |
| `add_dataset_import_file`                    | `datasets:write`  | yes          | Add an uploaded file to be imported into a dataset                                             |
| `add_record_alias`                           | `projects:write`  | yes          | Add an alias to a record                                                                       |
| `add_records_to_legal_hold`                  | `lab:write`       | yes          | Add records to a legal hold                                                                    |
| `add_registry_parent`                        | `lab:write`       | yes          | Link a registry entry to a parent                                                              |
| `add_report_section`                         | `lab:write`       | yes          | Add a report section                                                                           |
| `add_series_member`                          | `lab:write`       | yes          | Add an experiment to a series                                                                  |
| `add_step_plate_run`                         | `lab:write`       | yes          | Put a plate run in a protocol step                                                             |
| `add_step_result`                            | `lab:write`       | yes          | Record a result on a protocol step                                                             |
| `add_term`                                   | `schema:write`    | yes          | Add a choice to a shared list, optionally linked to a public term                              |
| `advance_sample_workflow`                    | `lab:write`       | yes          | Move a sample to another stage                                                                 |
| `aliquot_sample`                             | `lab:write`       | yes          | Split a sample into portions                                                                   |
| `amend_experiment_part`                      | `lab:write`       | yes          | Reopen a signed part of an experiment to amend it                                              |
| `analysis_dataset_version_flags`             | `datasets:read`   | no           | The value flags a dataset snapshot kept                                                        |
| `analysis_view_citations`                    | `lab:read`        | no           | List where an analysis view is cited                                                           |
| `analysis_view_source_status`                | `lab:read`        | no           | Check an analysis view’s sources                                                               |
| `append_connector_run_log`                   | `lab:write`       | yes          | Add a line to a connector run’s log                                                            |
| `apply_column_promotion`                     | `schema:write`    | yes          | Make the change an approved column promotion asked for                                         |
| `apply_data_check_fix`                       | `schema:write`    | yes          | Fix one finding: set a unit or a description                                                   |
| `apply_dataset_model_upgrade`                | `schema:write`    | yes          | Move a dataset to another measurement table version                                            |
| `apply_dataset_schema_evolution`             | `schema:publish`  | no           | Change a published measurement table in one step                                               |
| `apply_lab_setup_import`                     | `schema:write`    | yes          | Import a setup file: create what is missing, change what the admin chose                       |
| `apply_milestone_template`                   | `projects:write`  | yes          | Add a milestone template’s plan to a project                                                   |
| `apply_model_field_evolution`                | `schema:write`    | yes          | Change or retire a field that records already use                                              |
| `apply_record_workflow_preset`               | `schema:write`    | yes          | Give a kind the Simple, Reviewed or Regulated workflow                                         |
| `approve_approval_request`                   | `reviews:write`   | yes          | Approve an approval request                                                                    |
| `approve_review`                             | `reviews:write`   | yes          | Approve a submitted review                                                                     |
| `archive_plate_design`                       | `lab:write`       | yes          | Archive a plate design                                                                         |
| `archive_plate_run`                          | `lab:write`       | yes          | Archive a plate run                                                                            |
| `archive_project`                            | `lab:write`       | yes          | Archive a project                                                                              |
| `archive_record`                             | `projects:write`  | yes          | Archive a record                                                                               |
| `archive_sample`                             | `lab:write`       | yes          | Archive a sample                                                                               |
| `assign_custom_role`                         | `lab:write`       | yes          | Give someone a custom role, or take it away                                                    |
| `assign_planner_item_to_study`               | `lab:write`       | yes          | File a planner workstream or task under a study                                                |
| `assign_protocol_training`                   | `lab:write`       | yes          | Give someone a protocol to train on                                                            |
| `assign_record`                              | `lab:write`       | yes          | Assign a record to a person                                                                    |
| `assign_task_resource`                       | `lab:write`       | yes          | Book a resource for a planner task                                                             |
| `attach_instrument_raw_file`                 | `lab:write`       | yes          | Attach an uploaded raw file to an instrument run                                               |
| `audit_events`                               | `lab:read`        | no           | Search the audit log                                                                           |
| `audit_verification_status`                  | `lab:read`        | no           | See the result of the last full audit check                                                    |
| `available_review_workflows`                 | `reviews:read`    | no           | The review workflows records can be submitted to                                               |
| `begin_ai_change_set`                        | `lab:write`       | yes          | Start a set of changes that can be undone                                                      |
| `bind_chart_revision`                        | `lab:write`       | yes          | Bind a chart to a revision                                                                     |
| `bind_report_section_source`                 | `lab:write`       | yes          | Bind a report section to its source                                                            |
| `cancel_booking`                             | `lab:write`       | yes          | Cancel a booking                                                                               |
| `cancel_instrument_job`                      | `lab:write`       | yes          | Stop a robot job                                                                               |
| `cancel_pipeline_run`                        | `pipelines:write` | yes          | Cancel a run                                                                                   |
| `cancel_plate_worklist`                      | `lab:write`       | yes          | Cancel a worklist                                                                              |
| `cancel_reagent_order`                       | `lab:write`       | yes          | Cancel a reagent order                                                                         |
| `cancel_sample_reservation`                  | `lab:write`       | yes          | Cancel a reservation                                                                           |
| `cancel_shipment`                            | `lab:write`       | yes          | Cancel a shipment                                                                              |
| `cancel_stocktake`                           | `lab:write`       | yes          | Cancel a stocktake                                                                             |
| `change_member_role`                         | `lab:write`       | yes          | Change a member’s role                                                                         |
| `check_dataset_contract`                     | `lab:write`       | yes          | Check rows against a dataset’s contract before committing them                                 |
| `check_record_batch_contract`                | `lab:read`        | no           | Check records about to be created against their model’s contract                               |
| `check_record_contract`                      | `lab:read`        | no           | Does a record meet its model’s contract?                                                       |
| `clear_dataset_value_flag`                   | `datasets:write`  | yes          | Clear a flag on a dataset value                                                                |
| `clear_instrument_robot`                     | `lab:write`       | yes          | Stop treating an instrument as a robot                                                         |
| `client_portal_identity`                     | `lab:read`        | no           | See which client portal you belong to                                                          |
| `client_portal_messages`                     | `lab:read`        | no           | Read the messages in a client’s portal                                                         |
| `client_portal_milestones`                   | `lab:read`        | no           | List the milestones of a portal project                                                        |
| `client_portal_preview_projects`             | `lab:read`        | no           | See the projects a client’s portal shows                                                       |
| `client_portal_preview_records`              | `lab:read`        | no           | See the records a client’s portal shows                                                        |
| `client_portal_projects`                     | `lab:read`        | no           | List the projects in your client portal                                                        |
| `client_portal_record_document`              | `lab:read`        | no           | Read a record shared in your client portal                                                     |
| `client_portal_records`                      | `lab:read`        | no           | List the records shared in your client portal                                                  |
| `client_portal_reports`                      | `lab:read`        | no           | List the reports shared in your client portal                                                  |
| `commit_dataset_import`                      | `lab:write`       | yes          | Import rows into a dataset                                                                     |
| `commit_dataset_row_batch_atomic`            | `datasets:write`  | yes          | Commit a large batch of dataset rows in one go                                                 |
| `compare_dataset_versions`                   | `datasets:read`   | no           | Compare two dataset snapshots                                                                  |
| `complete_connector_run`                     | `lab:write`       | yes          | Finish a connector run                                                                         |
| `complete_instrument_run`                    | `lab:write`       | yes          | Mark a run as completed                                                                        |
| `complete_plate_worklist`                    | `lab:write`       | yes          | Complete a worklist from the robot log                                                         |
| `complete_stocktake`                         | `lab:write`       | yes          | Complete a stocktake                                                                           |
| `complete_workspace_setup`                   | `lab:write`       | yes          | Name the lab, set its time zone and add starter tables                                         |
| `compose_analysis_definition`                | `lab:write`       | yes          | Compose an analysis definition from a chart                                                    |
| `configure_model_field_semantics`            | `schema:write`    | yes          | Say what a draft field measures                                                                |
| `configure_model_relationship_rule`          | `schema:write`    | yes          | Set how records of one type link to another                                                    |
| `confirm_protocol_version_current`           | `lab:write`       | yes          | Confirm a protocol version is still current                                                    |
| `consume_sample`                             | `lab:write`       | yes          | Use up part of a sample                                                                        |
| `convert_pipeline_to_standard`               | `pipelines:write` | yes          | Convert a Simple pipeline to Standard                                                          |
| `convert_quantity`                           | `lab:read`        | no           | A number in another unit of the same kind                                                      |
| `create_and_activate_model_field`            | `schema:write`    | yes          | Add a field to a record type and switch it on                                                  |
| `create_booking`                             | `lab:write`       | yes          | Book an instrument                                                                             |
| `create_calendar_feed`                       | `lab:write`       | yes          | Make a calendar subscription link                                                              |
| `create_calendar_resource`                   | `lab:write`       | yes          | Add something that can be booked                                                               |
| `create_client`                              | `lab:write`       | yes          | Add a client organisation                                                                      |
| `create_comment`                             | `lab:write`       | yes          | Comment on a submitted revision                                                                |
| `create_converter_parser`                    | `lab:write`       | yes          | Add a parser that uses a vendor converter                                                      |
| `create_custom_role`                         | `lab:write`       | yes          | Make a custom role                                                                             |
| `create_dataset_schema_definition`           | `schema:write`    | yes          | Create a measurement table                                                                     |
| `create_dataset_schema_subtype`              | `schema:write`    | yes          | Create a measurement table that extends another                                                |
| `create_dataset_structure_from_file`         | `datasets:write`  | yes          | Make a published measurement table from a file’s columns                                       |
| `create_dependency`                          | `lab:write`       | yes          | Add a dependency between planner tasks                                                         |
| `create_experiment_part`                     | `lab:write`       | yes          | Add a part to an experiment                                                                    |
| `create_inbox_item`                          | `pipelines:write` | yes          | Leave an Inbox item for someone                                                                |
| `create_instrument`                          | `lab:write`       | yes          | Add an instrument                                                                              |
| `create_instrument_run`                      | `lab:write`       | yes          | Start recording a run on an instrument                                                         |
| `create_invitation`                          | `lab:write`       | yes          | Invite someone to the workspace                                                                |
| `create_legal_hold`                          | `lab:write`       | yes          | Place a legal hold                                                                             |
| `create_milestone_template`                  | `projects:write`  | yes          | Make a milestone template                                                                      |
| `create_model_field`                         | `schema:write`    | yes          | Add a draft field to a record type                                                             |
| `create_model_field_option`                  | `schema:write`    | yes          | Add a choice to a category field                                                               |
| `create_model_record`                        | `projects:write`  | yes          | Add a record of any record type                                                                |
| `create_model_rule`                          | `schema:write`    | yes          | Add a rule to a record type                                                                    |
| `create_model_subtype`                       | `schema:write`    | yes          | Add a kind of a record type                                                                    |
| `create_next_dataset_schema_version`         | `schema:write`    | yes          | Start a new draft version of a measurement table                                               |
| `create_notebook_template`                   | `schema:write`    | yes          | Add a notebook template                                                                        |
| `create_notebook_template_version`           | `schema:write`    | yes          | Start a new draft version of a notebook template                                               |
| `create_parser_version`                      | `lab:write`       | yes          | Add a parser version                                                                           |
| `create_pipeline_connection`                 | `admin:write`     | yes          | Add a pipeline connection                                                                      |
| `create_pipeline_definition`                 | `pipelines:write` | yes          | Create a pipeline                                                                              |
| `create_pipeline_schedule`                   | `pipelines:write` | yes          | Add a pipeline schedule                                                                        |
| `create_plan_from_project`                   | `lab:write`       | yes          | Copy the plan of one project into another                                                      |
| `create_planned_experiment`                  | `lab:write`       | yes          | Create an experiment from a plan, in one step                                                  |
| `create_plate_design`                        | `lab:write`       | yes          | Create a plate design                                                                          |
| `create_plate_run`                           | `lab:write`       | yes          | Create a plate run                                                                             |
| `create_plate_snapshot`                      | `lab:write`       | yes          | Keep a snapshot of a plate read on an instrument run                                           |
| `create_plate_worklist`                      | `lab:write`       | yes          | Create a liquid handler worklist                                                               |
| `create_project_folder`                      | `lab:write`       | yes          | Make a folder in a project                                                                     |
| `create_project_from_structure`              | `lab:write`       | yes          | Start a new project with the structure of an existing one                                      |
| `create_protocol_version`                    | `lab:write`       | yes          | Start a new protocol version                                                                   |
| `create_qc_series`                           | `lab:write`       | yes          | Track a value for quality control                                                              |
| `create_record_comment`                      | `lab:write`       | yes          | Comment on a notebook                                                                          |
| `create_record_link`                         | `projects:write`  | yes          | Link two records                                                                               |
| `create_record_model_version`                | `schema:write`    | yes          | Start a new draft version of a record type                                                     |
| `create_recurring_schedule`                  | `lab:write`       | yes          | Create a recurring booking or experiment                                                       |
| `create_registry_entry`                      | `lab:write`       | yes          | Add a registry entry                                                                           |
| `create_registry_model`                      | `schema:write`    | yes          | Add a registry                                                                                 |
| `create_report_definition`                   | `lab:write`       | yes          | Create a report                                                                                |
| `create_request_model`                       | `schema:write`    | yes          | Add a request form                                                                             |
| `create_sample_reservation`                  | `lab:write`       | yes          | Hold part of a sample for an experiment                                                        |
| `create_sheet_comment`                       | `lab:write`       | yes          | Comment on a sheet                                                                             |
| `create_sheet_definition`                    | `schema:write`    | yes          | Add a reusable sheet layout                                                                    |
| `create_sheet_definition_version`            | `schema:write`    | yes          | Start a new draft version of a sheet layout                                                    |
| `create_shipment`                            | `lab:write`       | yes          | Create a shipment                                                                              |
| `create_starter_model`                       | `schema:write`    | yes          | Add a record type from a starter                                                               |
| `create_storage_box`                         | `lab:write`       | yes          | Add a box to a rack                                                                            |
| `create_storage_location`                    | `lab:write`       | yes          | Add a site, room, freezer, shelf or rack                                                       |
| `create_storage_unit_type`                   | `schema:write`    | yes          | Add a kind of storage unit                                                                     |
| `create_study`                               | `lab:write`       | yes          | Create a study                                                                                 |
| `create_study_deliverable`                   | `lab:write`       | yes          | Add a deliverable to a planner task                                                            |
| `create_study_task`                          | `lab:write`       | yes          | Create a planner task                                                                          |
| `create_study_workstream`                    | `lab:write`       | yes          | Create a workstream                                                                            |
| `create_term_list`                           | `schema:write`    | yes          | Add a lab-wide list of choices                                                                 |
| `create_term_list_from_options`              | `schema:write`    | yes          | Copy a choice field’s own choices into a new shared list                                       |
| `create_webhook_parser`                      | `lab:write`       | yes          | Add a parser that is an address elsewhere                                                      |
| `create_webhook_subscription`                | `webhooks:write`  | yes          | Add a webhook subscription                                                                     |
| `create_workspace_group`                     | `lab:write`       | yes          | Make a group of people                                                                         |
| `create_workspace_model`                     | `schema:write`    | yes          | Add a record type                                                                              |
| `create_workspace_unit`                      | `schema:write`    | yes          | Add a unit of your own                                                                         |
| `data_check_report`                          | `lab:read`        | no           | What a lab could set up better in its record fields                                            |
| `dataset_import_list`                        | `lab:read`        | no           | List the imports into a dataset                                                                |
| `dataset_list_summary`                       | `datasets:read`   | no           | List datasets with row and issue counts                                                        |
| `dataset_sheet_options`                      | `datasets:read`   | no           | Sheets that can open a dataset                                                                 |
| `dataset_value_context`                      | `datasets:read`   | no           | One dataset row with its values                                                                |
| `dataset_version_list`                       | `datasets:read`   | no           | List the snapshots of a dataset                                                                |
| `dataset_version_retention`                  | `datasets:read`   | no           | Why a dataset snapshot is kept, and until when                                                 |
| `dataset_version_rows_json`                  | `lab:read`        | no           | Read a dataset version as rows                                                                 |
| `decide_project_access_request`              | `lab:write`       | yes          | Approve or decline a request for edit access                                                   |
| `delete_ai_preference`                       | `lab:write`       | yes          | Delete a saved preference                                                                      |
| `delete_analysis_definition`                 | `lab:write`       | yes          | Delete an analysis definition                                                                  |
| `delete_analysis_view`                       | `lab:write`       | yes          | Delete an analysis view                                                                        |
| `delete_assistant_conversation`              | `lab:write`       | yes          | Delete a conversation with the assistant                                                       |
| `delete_comment`                             | `lab:write`       | yes          | Delete a comment                                                                               |
| `delete_connector`                           | `lab:write`       | yes          | Delete a connector                                                                             |
| `delete_custom_role`                         | `lab:write`       | yes          | Delete a custom role                                                                           |
| `delete_data_contract`                       | `lab:write`       | yes          | Delete a data contract                                                                         |
| `delete_dataset_schema_version`              | `schema:write`    | yes          | Discard a draft measurement table version                                                      |
| `delete_dependency`                          | `lab:write`       | yes          | Remove a dependency between planner tasks                                                      |
| `delete_experiment_draft`                    | `projects:write`  | yes          | Delete a draft experiment                                                                      |
| `delete_experiment_part`                     | `lab:write`       | yes          | Delete a part of an experiment                                                                 |
| `delete_file`                                | `lab:write`       | yes          | Delete a file                                                                                  |
| `delete_lineage_target`                      | `lab:write`       | yes          | Remove a lineage endpoint                                                                      |
| `delete_milestone_template`                  | `projects:write`  | yes          | Delete a milestone template                                                                    |
| `delete_parser`                              | `lab:write`       | yes          | Delete a parser                                                                                |
| `delete_pipeline_connection`                 | `admin:write`     | yes          | Remove a pipeline connection                                                                   |
| `delete_pipeline_parameter_set`              | `pipelines:write` | yes          | Delete a parameter set                                                                         |
| `delete_pipeline_schedule`                   | `pipelines:write` | yes          | Delete a pipeline schedule                                                                     |
| `delete_project_folder`                      | `lab:write`       | yes          | Delete a folder that holds no records                                                          |
| `delete_qc_series`                           | `lab:write`       | yes          | Stop tracking a series                                                                         |
| `delete_storage_unit_type`                   | `schema:write`    | yes          | Delete a kind of storage unit                                                                  |
| `delete_study_deliverable`                   | `lab:write`       | yes          | Remove a planner deliverable or milestone condition                                            |
| `delete_study_task`                          | `lab:write`       | yes          | Delete a planner task                                                                          |
| `delete_study_workstream`                    | `projects:write`  | yes          | Delete a phase                                                                                 |
| `delete_workspace_group`                     | `lab:write`       | yes          | Delete a group                                                                                 |
| `delete_workspace_unit`                      | `schema:write`    | yes          | Delete a unit you added                                                                        |
| `disable_agent_operation_policy`             | `lab:write`       | yes          | Turn off an agent operation policy                                                             |
| `disable_extension`                          | `admin:write`     | yes          | Switch a plugin off                                                                            |
| `discard_record_model_version`               | `schema:write`    | yes          | Throw away a draft version of a record type                                                    |
| `discover_model_dependencies`                | `schema:read`     | no           | What uses a record type                                                                        |
| `dismiss_data_check`                         | `schema:write`    | yes          | Leave a finding as it is, for good                                                             |
| `dismiss_instrument_qualification_request`   | `lab:write`       | yes          | Dismiss a qualification request                                                                |
| `dismiss_schedule_proposal`                  | `lab:write`       | yes          | Dismiss a proposed schedule                                                                    |
| `dispose_sample`                             | `lab:write`       | yes          | Dispose of a sample                                                                            |
| `dissolve_experiment_series`                 | `lab:write`       | yes          | Stop treating an experiment as a series                                                        |
| `duplicate_booking`                          | `lab:write`       | yes          | Copy a booking to another time                                                                 |
| `duplicate_pipeline_definition`              | `pipelines:write` | yes          | Duplicate a pipeline version as a new pipeline                                                 |
| `edit_booking`                               | `lab:write`       | yes          | Change a booking                                                                               |
| `edit_comment`                               | `lab:write`       | yes          | Change a comment you wrote                                                                     |
| `edit_sample`                                | `lab:write`       | yes          | Edit a sample’s details                                                                        |
| `edit_study`                                 | `lab:write`       | yes          | Change a study                                                                                 |
| `edit_study_task`                            | `lab:write`       | yes          | Change a planner task                                                                          |
| `enable_extension`                           | `admin:write`     | yes          | Switch a plugin on                                                                             |
| `end_recurring_schedule`                     | `lab:write`       | yes          | End a recurring schedule                                                                       |
| `end_step_timer`                             | `lab:write`       | yes          | End a step timer                                                                               |
| `enrol_sample_in_workflow`                   | `lab:write`       | yes          | Put a sample into a workflow                                                                   |
| `experiment_open_issue_counts`               | `projects:read`   | no           | Open issues on each experiment                                                                 |
| `experiment_readiness`                       | `projects:read`   | no           | What an experiment still needs before it can be submitted                                      |
| `experiment_tab_counts`                      | `projects:read`   | no           | How many experiments are in each status                                                        |
| `export_audit_log`                           | `lab:read`        | no           | Export the audit log between two dates                                                         |
| `export_data_contract_odcs`                  | `lab:read`        | no           | Export a data contract as ODCS                                                                 |
| `export_lab_setup`                           | `schema:read`     | no           | Export term lists, record types, sheet layouts, workflows, templates and pipelines as one file |
| `extract_sheet_definition_draft`             | `schema:write`    | yes          | Turn part of a sheet into a reusable definition                                                |
| `fail_connector_run`                         | `lab:write`       | yes          | Mark a connector run as failed                                                                 |
| `fail_instrument_run`                        | `lab:write`       | yes          | Mark a run as failed                                                                           |
| `file_version_chain`                         | `lab:read`        | no           | List the versions of a file                                                                    |
| `finish_agent_action`                        | `lab:write`       | yes          | Record how an agent action ended                                                               |
| `finish_ai_change_set`                       | `lab:write`       | yes          | Close a set of changes                                                                         |
| `flag_dataset_value`                         | `datasets:write`  | yes          | Flag a dataset value                                                                           |
| `folder_items_list`                          | `lab:read`        | no           | List the datasets, sheets, analysis views and pipelines in a folder                            |
| `follow_project`                             | `lab:write`       | yes          | Follow a project                                                                               |
| `follow_record`                              | `lab:write`       | yes          | Follow a record                                                                                |
| `freeze_analysis_block`                      | `lab:write`       | yes          | Freeze an analysis block                                                                       |
| `freeze_chart`                               | `lab:write`       | yes          | Freeze a chart                                                                                 |
| `generate_report`                            | `lab:write`       | yes          | Generate a report                                                                              |
| `get_backup_status`                          | `lab:read`        | no           | See the backup schedule, the newest backups and how old the last good one is                   |
| `grant_project_access`                       | `lab:write`       | yes          | Give a person access to a project                                                              |
| `import_data_contract_odcs`                  | `lab:write`       | yes          | Import a data contract from ODCS                                                               |
| `import_protocol`                            | `projects:write`  | yes          | Import a protocol as a draft protocol                                                          |
| `import_scientific_rows`                     | `lab:write`       | yes          | Import rows into a scientific table                                                            |
| `inbox_needs_action_counts`                  | `lab:read`        | no           | Count the Inbox items that need you                                                            |
| `inbox_work_items_page`                      | `lab:read`        | no           | Read a page of your Inbox                                                                      |
| `ingest_observation`                         | `lab:write`       | yes          | Send a reading from a run                                                                      |
| `insert_sheet_block`                         | `projects:write`  | yes          | Add a measurement table block to a notebook                                                    |
| `install_starter_structures`                 | `lab:write`       | yes          | Add starter measurement tables                                                                 |
| `instrument_history`                         | `lab:read`        | no           | The history of an instrument                                                                   |
| `instrument_qualification_list`              | `lab:read`        | no           | List who is qualified on an instrument                                                         |
| `is_record_on_hold`                          | `lab:read`        | no           | Is a record on legal hold                                                                      |
| `keep_dataset_version`                       | `datasets:write`  | yes          | Keep a dataset snapshot from being pruned                                                      |
| `leave_sample_workflow`                      | `lab:write`       | yes          | Take a sample out of its workflow                                                              |
| `link_intake_dataset`                        | `lab:write`       | yes          | File a dataset a connector made in a project and run                                           |
| `link_plate_run`                             | `lab:write`       | yes          | Add a plate run to an experiment                                                               |
| `link_run_record`                            | `lab:write`       | yes          | Link a run to an experiment or record                                                          |
| `link_study_deliverable_evidence`            | `lab:write`       | yes          | Attach evidence to a planner deliverable                                                       |
| `link_study_experiment`                      | `lab:write`       | yes          | Add an experiment to a study                                                                   |
| `link_study_project`                         | `lab:write`       | yes          | Add a project to a study                                                                       |
| `list_capabilities`                          | `lab:read`        | no           | List the capabilities you have in the workspace                                                |
| `list_compound_lots`                         | `lab:read`        | no           | List the lots of a compound                                                                    |
| `list_configuration_vocabularies`            | `lab:read`        | no           | List every category field and its terms                                                        |
| `list_expiring_materials`                    | `pipelines:write` | yes          | List the stock that expires soon                                                               |
| `list_field_meanings`                        | `lab:read`        | no           | The description, unit, shared list and public terms of every field                             |
| `list_instrument_feed_series`                | `lab:read`        | no           | Chart data for an instrument feed                                                              |
| `list_model_rules`                           | `schema:read`     | no           | List the rules on record types                                                                 |
| `list_sql_logins`                            | `lab:read`        | no           | List the read-only SQL logins                                                                  |
| `list_term_lists`                            | `lab:read`        | no           | Every shared term list with its terms                                                          |
| `list_workspace_sessions`                    | `lab:read`        | no           | List the signed-in sessions of the members                                                     |
| `log_instrument_service`                     | `lab:write`       | yes          | Log a service visit                                                                            |
| `lookup_sample_by_barcode`                   | `lab:read`        | no           | Find a sample by its barcode                                                                   |
| `mark_notifications_read`                    | `lab:write`       | yes          | Mark your notifications as read                                                                |
| `mark_reagent_ordered`                       | `lab:write`       | yes          | Mark a reagent order as placed                                                                 |
| `mark_shipment_in_transit`                   | `lab:write`       | yes          | Mark a shipment as sent                                                                        |
| `mark_work_items_seen`                       | `lab:write`       | yes          | Mark Inbox items as seen                                                                       |
| `match_sample_locations`                     | `lab:write`       | yes          | Match free-text sample locations to box positions                                              |
| `materialise_recurring_schedule`             | `lab:write`       | yes          | Create the next runs of a schedule now                                                         |
| `measurement_table_sources`                  | `datasets:read`   | no           | The datasets, and their snapshots, that hold a measurement table                               |
| `migrate_open_experiments_to_model_version`  | `schema:publish`  | no           | Move open experiments onto a published version                                                 |
| `model_field_usage`                          | `schema:read`     | no           | How many records use a field                                                                   |
| `model_record_validation`                    | `projects:read`   | no           | Check a record against its type’s fields and rules                                             |
| `move_experiment_part`                       | `lab:write`       | yes          | Reorder the parts of an experiment                                                             |
| `move_record`                                | `projects:write`  | yes          | Move a record to a status of its workflow                                                      |
| `move_record_to_project`                     | `lab:write`       | yes          | Move a record to another project                                                               |
| `move_records_to_folder`                     | `lab:write`       | yes          | Move records into a folder, or out of every folder                                             |
| `move_sample_to_position`                    | `lab:write`       | yes          | Put a sample in a box position                                                                 |
| `move_series_member`                         | `lab:write`       | yes          | Move an experiment within its series                                                           |
| `move_study_task_due`                        | `lab:write`       | yes          | Move a planner task’s due date                                                                 |
| `move_to_folder`                             | `lab:write`       | yes          | Move datasets, sheets, analysis views or pipelines into a folder                               |
| `my_instrument_training_gaps`                | `lab:read`        | no           | Training the caller still needs for an instrument                                              |
| `my_project_permissions`                     | `lab:read`        | no           | See what you can do on every project                                                           |
| `open_dataset_in_sheet`                      | `datasets:write`  | yes          | Open a dataset in a new sheet                                                                  |
| `override_gate`                              | `lab:write`       | yes          | Go on past a gate that warns, with a reason                                                    |
| `part_signoff_preview`                       | `lab:read`        | no           | Show what signing a part would cover                                                           |
| `parts_in_range`                             | `lab:read`        | no           | List the parts of running experiments that fall in a range of days                             |
| `pin_protocol_reference`                     | `lab:write`       | yes          | Pin a protocol to an experiment and copy its steps and gates                                   |
| `pipeline_lakehouse_settings`                | `lab:read`        | no           | Whether pipeline steps may run SQL over the open tables                                        |
| `pipeline_start_events`                      | `pipelines:read`  | no           | Snapshots a pipeline’s snapshot starts heard                                                   |
| `plan_dataset_row`                           | `datasets:write`  | yes          | Add a planned row to a dataset                                                                 |
| `pool_samples`                               | `lab:write`       | yes          | Pool samples                                                                                   |
| `post_client_portal_message`                 | `lab:write`       | yes          | Post a message in a client’s portal                                                            |
| `prepare_solution`                           | `lab:write`       | yes          | Prepare a solution from lots                                                                   |
| `preview_ai_undo`                            | `lab:read`        | no           | Preview undoing a set of changes                                                               |
| `preview_calculation_promotion`              | `schema:read`     | no           | Check whether a sheet calculation can become a shared one                                      |
| `preview_contract_rules`                     | `lab:read`        | no           | See what a change of rules would find                                                          |
| `preview_dataset_import_rows`                | `lab:read`        | no           | Check rows before importing them                                                               |
| `preview_dataset_model_upgrade`              | `datasets:read`   | no           | Preview moving a dataset to another measurement table version                                  |
| `preview_dataset_schema_evolution`           | `schema:read`     | no           | Preview a change to a published measurement table                                              |
| `preview_hard_delete`                        | `projects:read`   | no           | What deleting something for good would remove or be blocked by                                 |
| `preview_lab_setup_import`                   | `schema:read`     | no           | See what importing a setup file would add or change                                            |
| `preview_local_field_promotion`              | `sheets:read`     | no           | Check making a sheet’s own column a shared field                                               |
| `preview_model_field_evolution`              | `schema:read`     | no           | Check a field change before making it                                                          |
| `preview_sheet_definition_extraction`        | `sheets:read`     | no           | Check turning part of a sheet into a reusable definition                                       |
| `project_access_defaults`                    | `lab:read`        | no           | See the workspace’s project access defaults                                                    |
| `project_access_requests_list`               | `lab:read`        | no           | List requests for edit access                                                                  |
| `project_access_rules`                       | `lab:read`        | no           | List the access rules of a project                                                             |
| `project_list_summary`                       | `lab:read`        | no           | List projects with record counts and last activity                                             |
| `project_members`                            | `lab:read`        | no           | List the people on a project                                                                   |
| `project_permissions`                        | `lab:read`        | no           | See what you can do on a project                                                               |
| `project_review_candidates`                  | `lab:read`        | no           | List the people who may review work in a project                                               |
| `promote_calculation`                        | `schema:write`    | yes          | Move a sheet calculation to its definition or a measurement table                              |
| `promote_local_field`                        | `schema:write`    | yes          | Make a sheet’s own column a shared field                                                       |
| `protocol_version_usage`                     | `lab:read`        | no           | See where a protocol version is used                                                           |
| `publish_dataset_schema_version`             | `schema:publish`  | no           | Publish a measurement table version                                                            |
| `publish_notebook_template_version`          | `schema:publish`  | no           | Publish a draft version of a notebook template                                                 |
| `publish_plate_run_measurements`             | `lab:write`       | yes          | Give a plate run’s results to its samples                                                      |
| `publish_record_model_version`               | `schema:publish`  | no           | Publish a draft version of a record type                                                       |
| `publish_sheet_definition_version`           | `schema:publish`  | no           | Publish a draft version of a sheet layout                                                      |
| `quarantine_file`                            | `lab:write`       | yes          | Quarantine a file                                                                              |
| `quarantine_sample`                          | `lab:write`       | yes          | Quarantine a sample                                                                            |
| `query_measurement_table_rows`               | `datasets:read`   | no           | Rows of a measurement table across every dataset that holds it                                 |
| `query_storage_readings`                     | `lab:read`        | no           | Read freezer and room readings                                                                 |
| `queue_instrument_job`                       | `lab:write`       | yes          | Send a worklist to a robot                                                                     |
| `reagent_attention_summary`                  | `lab:read`        | no           | Count materials that are low, expiring or expired                                              |
| `receive_reagent_order`                      | `lab:write`       | yes          | Receive a reagent order                                                                        |
| `receive_sample`                             | `lab:write`       | yes          | Receive stock of a sample                                                                      |
| `receive_shipment`                           | `lab:write`       | yes          | Receive a shipment                                                                             |
| `recompute_dataset_system_flags`             | `datasets:write`  | yes          | Run the value checks on a dataset again                                                        |
| `record_board`                               | `lab:read`        | no           | One column per status of a kind’s workflow, with its records                                   |
| `record_client_sharing`                      | `lab:read`        | no           | See how a record is shared with its client                                                     |
| `record_comments`                            | `lab:read`        | no           | List the comments on a notebook                                                                |
| `record_gates`                               | `lab:read`        | no           | List the gates of an experiment and what each still waits on                                   |
| `record_instrument_calibration`              | `lab:write`       | yes          | Record a calibration                                                                           |
| `record_instrument_readings`                 | `lab:write`       | yes          | Record instrument readings                                                                     |
| `record_instrument_run_document`             | `lab:write`       | yes          | Keep an Allotrope document with an instrument run                                              |
| `record_intake_failure`                      | `lab:write`       | yes          | Report a file a connector could not bring in                                                   |
| `record_model_version_usage`                 | `schema:read`     | no           | How many records are on each version of a record type                                          |
| `record_part_signoffs`                       | `lab:read`        | no           | List where each part of an experiment stands on signatures                                     |
| `record_parts`                               | `lab:read`        | no           | List the parts of an experiment with where each stands                                         |
| `record_pipeline_version_push`               | `pipelines:write` | yes          | Record a push of the version file on a draft                                                   |
| `record_protocol_deviation_reason`           | `lab:write`       | yes          | Give the reason for a protocol deviation                                                       |
| `record_protocol_trained`                    | `lab:write`       | yes          | Record someone as trained on a protocol                                                        |
| `record_qc_check`                            | `lab:write`       | yes          | Record a quality check on an instrument run                                                    |
| `record_qc_point`                            | `lab:write`       | yes          | Add a value to a series                                                                        |
| `record_reagent_movement`                    | `lab:write`       | yes          | Record a stock movement on a material                                                          |
| `record_recent_view`                         | `lab:write`       | yes          | Add something to your recently viewed list                                                     |
| `record_results`                             | `datasets:read`   | no           | Every result on a record, by measurement table                                                 |
| `record_run_sample_results`                  | `lab:write`       | yes          | Record per-sample results for a run                                                            |
| `record_sample_label_print`                  | `lab:write`       | yes          | Record that a sample label was printed                                                         |
| `record_sample_measurement`                  | `lab:write`       | yes          | Record a measurement on a sample                                                               |
| `record_series`                              | `lab:read`        | no           | Which series an experiment is in                                                               |
| `record_steps`                               | `lab:read`        | no           | List the steps of an experiment with their status                                              |
| `record_stocktake_scan`                      | `lab:write`       | yes          | Record a scanned item                                                                          |
| `record_storage_readings`                    | `lab:write`       | yes          | Record freezer or room readings                                                                |
| `record_timeline`                            | `lab:read`        | no           | See everything that happened to a record                                                       |
| `record_workflow`                            | `lab:read`        | no           | The statuses and rules a kind of record follows                                                |
| `record_workflow_overview`                   | `lab:read`        | no           | Every kind with the workflow it follows                                                        |
| `record_workflow_preview`                    | `lab:read`        | no           | What a preset would do before it is applied                                                    |
| `register_connector`                         | `lab:write`       | yes          | Add a connector                                                                                |
| `register_replacement_lot`                   | `lab:write`       | yes          | Register a replacement lot                                                                     |
| `register_samples`                           | `lab:write`       | yes          | Register several samples at once                                                               |
| `registry_find_duplicates`                   | `lab:read`        | no           | Find similar registry entries                                                                  |
| `registry_sameness_matches`                  | `lab:read`        | no           | Find registry entries that a plugin rule says are the same thing                               |
| `reinstate_member`                           | `lab:write`       | yes          | Switch a suspended member back on                                                              |
| `reissue_invitation`                         | `lab:write`       | yes          | Give an invitation a new link                                                                  |
| `reject_review`                              | `reviews:write`   | yes          | Reject a submitted review                                                                      |
| `remind_pipeline_run`                        | `pipelines:write` | yes          | Remind the people a waiting run is waiting on                                                  |
| `remove_contract_rule`                       | `lab:write`       | yes          | Remove a rule from a data contract                                                             |
| `remove_extension`                           | `admin:write`     | yes          | Remove a plugin                                                                                |
| `remove_instrument_feed`                     | `lab:write`       | yes          | Remove an instrument feed                                                                      |
| `remove_member`                              | `lab:write`       | yes          | Remove a member from the workspace                                                             |
| `remove_model_relationship_rule`             | `schema:write`    | yes          | Remove a rule for how record types link                                                        |
| `remove_model_rule`                          | `schema:write`    | yes          | Remove a rule from a record type                                                               |
| `remove_project_access_rule`                 | `lab:write`       | yes          | Remove a project access rule                                                                   |
| `remove_project_member`                      | `lab:write`       | yes          | Remove a person from a project                                                                 |
| `remove_record_alias`                        | `projects:write`  | yes          | Remove an alias from a record                                                                  |
| `remove_record_workflow`                     | `schema:write`    | yes          | Take a kind back to the workspace default                                                      |
| `remove_registry_parent`                     | `lab:write`       | yes          | Remove a registry parent link                                                                  |
| `remove_report_section`                      | `lab:write`       | yes          | Remove a report section                                                                        |
| `remove_sample_from_position`                | `lab:write`       | yes          | Take a sample out of its box position                                                          |
| `remove_series_member`                       | `lab:write`       | yes          | Take an experiment out of its series                                                           |
| `rename_assistant_conversation`              | `lab:write`       | yes          | Rename a conversation with the assistant                                                       |
| `rename_client`                              | `lab:write`       | yes          | Rename a client                                                                                |
| `rename_file`                                | `lab:write`       | yes          | Rename a file                                                                                  |
| `rename_project_folder`                      | `lab:write`       | yes          | Rename a folder                                                                                |
| `rename_sheet_instance`                      | `sheets:write`    | yes          | Rename a sheet                                                                                 |
| `rename_storage_unit_type`                   | `schema:write`    | yes          | Rename a kind of storage unit                                                                  |
| `rename_workspace_group`                     | `lab:write`       | yes          | Rename a group                                                                                 |
| `reopen_comment_thread`                      | `lab:write`       | yes          | Reopen a comment thread                                                                        |
| `reorder_report_sections`                    | `lab:write`       | yes          | Reorder report sections                                                                        |
| `reorder_study_deliverables`                 | `lab:write`       | yes          | Reorder planner deliverables                                                                   |
| `reorder_study_workstreams`                  | `projects:write`  | yes          | Put a project’s phases in order                                                                |
| `reparent_dataset_schema`                    | `schema:write`    | yes          | Change what a measurement table extends                                                        |
| `reparent_record_model`                      | `schema:write`    | yes          | Move a record type under another                                                               |
| `replace_dataset_schema_version_fields`      | `schema:write`    | yes          | Set the fields of a draft measurement table version                                            |
| `replace_record_model_version_definition`    | `schema:write`    | yes          | Change a draft version of a record type                                                        |
| `reply_to_comment`                           | `lab:write`       | yes          | Reply to a comment                                                                             |
| `reporting_columns`                          | `lab:read`        | no           | List the columns of every SQL view                                                             |
| `reporting_models`                           | `lab:read`        | no           | List the read-only SQL views for data access                                                   |
| `request_agent_action`                       | `lab:write`       | yes          | Ask to take an action                                                                          |
| `request_backup`                             | `lab:write`       | yes          | Ask for a backup of the whole workspace now                                                    |
| `request_changes_on_review`                  | `reviews:write`   | yes          | Ask for changes on a submitted review                                                          |
| `request_column_promotion`                   | `schema:write`    | yes          | Ask for a sheet column to become a shared field, for approval                                  |
| `request_instrument_qualification`           | `lab:write`       | yes          | Ask to be qualified on an instrument                                                           |
| `request_parser_update`                      | `lab:write`       | yes          | Ask for a parser to be updated for a file                                                      |
| `request_part_signoff`                       | `lab:write`       | yes          | Ask someone to sign or countersign a part of an experiment                                     |
| `request_pipeline_publish`                   | `pipelines:write` | yes          | Ask for a pipeline version to be published                                                     |
| `request_project_edit_access`                | `lab:write`       | yes          | Ask for edit access to a project                                                               |
| `request_reagent_order`                      | `lab:write`       | yes          | Request a reagent order                                                                        |
| `request_repeat`                             | `lab:write`       | yes          | Ask for a measurement to be repeated                                                           |
| `request_schedule_proposal`                  | `lab:write`       | yes          | Ask for a proposed schedule for an experiment                                                  |
| `resolve_agent_action_level`                 | `lab:read`        | no           | What an agent may do with an action                                                            |
| `resolve_analysis_view_sources`              | `lab:write`       | yes          | Resolve newer data behind an analysis view                                                     |
| `resolve_cell_conflict`                      | `lab:write`       | yes          | Settle a sheet cell that two people changed at once                                            |
| `resolve_comment_thread`                     | `lab:write`       | yes          | Resolve a comment thread                                                                       |
| `resolve_intake_failure`                     | `lab:write`       | yes          | Close a problem bringing a file in                                                             |
| `resolve_intake_failures_for_file`           | `lab:write`       | yes          | Close every open problem for a file that has now come in                                       |
| `resolve_stocktake_item`                     | `lab:write`       | yes          | Resolve a stocktake mismatch                                                                   |
| `restore_data_check`                         | `schema:write`    | yes          | Show a dismissed finding again                                                                 |
| `restore_dataset_schema_definition`          | `schema:publish`  | no           | Restore a retired measurement table                                                            |
| `restore_file`                               | `lab:write`       | yes          | Restore a file                                                                                 |
| `restore_record`                             | `projects:write`  | yes          | Restore an archived record                                                                     |
| `restore_sample`                             | `lab:write`       | yes          | Restore an archived sample                                                                     |
| `restore_sheet_definition`                   | `schema:write`    | yes          | Restore a retired sheet layout                                                                 |
| `retarget_notebook_template_sheet_placement` | `schema:write`    | yes          | Point a sheet in a draft template at another definition version                                |
| `retention_due`                              | `lab:read`        | no           | Records past their retention time                                                              |
| `retire_dataset_schema_definition`           | `schema:publish`  | no           | Retire a measurement table                                                                     |
| `retire_model_field`                         | `schema:write`    | yes          | Retire a field                                                                                 |
| `retire_model_field_option`                  | `schema:write`    | yes          | Retire a choice on a category field                                                            |
| `retire_parser_version`                      | `lab:write`       | yes          | Retire a parser version                                                                        |
| `retire_pipeline_definition_version`         | `pipelines:write` | yes          | Retire a pipeline version                                                                      |
| `retire_sheet_definition`                    | `schema:write`    | yes          | Retire a sheet layout                                                                          |
| `retire_sheet_definition_version`            | `schema:write`    | yes          | Retire a version of a sheet layout                                                             |
| `retry_lineage_deliveries`                   | `lab:write`       | yes          | Try failed lineage events again                                                                |
| `retry_pipeline_run`                         | `pipelines:write` | yes          | Retry a failed run                                                                             |
| `return_approval_request`                    | `reviews:write`   | yes          | Return an approval request with a reason                                                       |
| `review_workflow_options`                    | `reviews:read`    | no           | The review workflows offered in settings                                                       |
| `revision_drift`                             | `reviews:read`    | no           | What changed on a record since a revision was submitted                                        |
| `revision_evidence_package`                  | `reviews:read`    | no           | The evidence package of a submitted revision                                                   |
| `revoke_calendar_feed`                       | `lab:write`       | yes          | Revoke a calendar subscription link                                                            |
| `revoke_instrument_qualification`            | `lab:write`       | yes          | Take a person’s qualification away                                                             |
| `revoke_invitation`                          | `lab:write`       | yes          | Withdraw a pending invitation                                                                  |
| `revoke_project_access`                      | `lab:write`       | yes          | Take a person off a project                                                                    |
| `revoke_sql_login`                           | `lab:write`       | yes          | Revoke a read-only SQL login                                                                   |
| `revoke_user_session`                        | `lab:write`       | yes          | Sign one session out                                                                           |
| `run_audit_verification`                     | `lab:write`       | yes          | Check the audit log and every signed record now                                                |
| `run_contract_check`                         | `lab:write`       | yes          | Check a data contract now                                                                      |
| `run_lab_watcher`                            | `lab:write`       | yes          | Run a lab watcher now                                                                          |
| `run_pipeline`                               | `pipelines:write` | yes          | Start a pipeline run                                                                           |
| `run_pipeline_version`                       | `pipelines:write` | yes          | Run one pipeline version                                                                       |
| `run_saved_search`                           | `projects:read`   | no           | Run a saved search                                                                             |
| `sample_measurement_provenance`              | `lab:read`        | no           | Where a sample’s measured values came from                                                     |
| `sample_quantity_balances`                   | `lab:read`        | no           | How much of a sample is left, used and held                                                    |
| `sample_release_check_status`                | `lab:read`        | no           | Whether a sample passes its release checks                                                     |
| `sample_storage_locations`                   | `lab:read`        | no           | List the storage places samples name                                                           |
| `save_ai_preference`                         | `lab:write`       | yes          | Save a preference for the assistant to follow                                                  |
| `save_analysis_definition`                   | `lab:write`       | yes          | Save an analysis definition                                                                    |
| `save_analysis_view`                         | `lab:write`       | yes          | Save an analysis view                                                                          |
| `save_assistant_conversation`                | `lab:write`       | yes          | Save a conversation with the assistant                                                         |
| `save_data_contract`                         | `lab:write`       | yes          | Make or change a data contract                                                                 |
| `save_lineage_target`                        | `lab:write`       | yes          | Add or change a lineage endpoint                                                               |
| `save_notification_preference`               | `lab:write`       | yes          | Choose how you are told about one kind of event                                                |
| `save_parser_mapping`                        | `lab:write`       | yes          | Save how a parser maps to a model                                                              |
| `save_pipeline_parameter_set`                | `pipelines:write` | yes          | Save a reusable parameter set                                                                  |
| `save_plate_design`                          | `lab:write`       | yes          | Save a plate design                                                                            |
| `save_plate_design_assay_setup`              | `lab:write`       | yes          | Remember an assay setup on its design                                                          |
| `save_plate_layout_template`                 | `lab:write`       | yes          | Save a plate layout template                                                                   |
| `save_plate_run_analysis`                    | `lab:write`       | yes          | Save the analysis of a plate run                                                               |
| `save_project_plan_as_milestone_template`    | `projects:write`  | yes          | Save a project’s plan as a milestone template                                                  |
| `save_record_workflow`                       | `schema:write`    | yes          | Replace the statuses and rules a kind follows                                                  |
| `save_sample_workflow`                       | `lab:write`       | yes          | Create or update a sample workflow                                                             |
| `save_search`                                | `projects:write`  | yes          | Save a search                                                                                  |
| `save_trail_evidence`                        | `lab:write`       | yes          | Keep a record’s audit trail as evidence                                                        |
| `search_cells`                               | `lab:read`        | no           | Find words inside dataset cells                                                                |
| `search_comments`                            | `lab:read`        | no           | Search comments                                                                                |
| `search_did_you_mean`                        | `lab:read`        | no           | Suggest things with a name close to the words                                                  |
| `search_facets`                              | `lab:read`        | no           | Count search matches by type, kind and project                                                 |
| `search_file_contents`                       | `lab:read`        | no           | Search inside files                                                                            |
| `search_plugin_index`                        | `lab:read`        | no           | Search what a plugin put in one of its indexes                                                 |
| `search_sheet_cells`                         | `sheets:read`     | no           | Search the values inside sheets                                                                |
| `series_members`                             | `lab:read`        | no           | List the experiments in a series                                                               |
| `series_rollup`                              | `lab:read`        | no           | What a series adds up to                                                                       |
| `set_agent_action_policy`                    | `lab:write`       | yes          | Set what agents may do with an action                                                          |
| `set_agent_definition_enabled`               | `lab:write`       | yes          | Switch an agent on or off                                                                      |
| `set_backup_settings`                        | `lab:write`       | yes          | Turn scheduled backups on or off, and set how often and how many to keep                       |
| `set_block_part`                             | `lab:write`       | yes          | Move a block to another part                                                                   |
| `set_calendar_resource_archived`             | `lab:write`       | yes          | Put a bookable item away, or bring it back                                                     |
| `set_client_archived`                        | `lab:write`       | yes          | Archive a client, or bring it back                                                             |
| `set_dataset_column_unit`                    | `schema:publish`  | no           | Set the unit of a dataset column                                                               |
| `set_dataset_intended_use`                   | `schema:publish`  | no           | Set the intended use of a dataset                                                              |
| `set_event_stream_retention`                 | `lab:write`       | yes          | Set how long the event stream keeps events                                                     |
| `set_experiment_decision`                    | `projects:write`  | yes          | Record whether an experiment supported its hypothesis                                          |
| `set_experiment_fields`                      | `projects:write`  | yes          | Set an experiment’s reviewer and planned end date                                              |
| `set_experiment_status`                      | `projects:write`  | yes          | Change an experiment’s status                                                                  |
| `set_extension_point_enabled`                | `admin:write`     | yes          | Switch part of a plugin on or off                                                              |
| `set_field_plugin_type`                      | `lab:write`       | yes          | Give a model field a plugin field type, or take it away                                        |
| `set_field_spec_limits`                      | `lab:write`       | yes          | Set result limits on a field                                                                   |
| `set_instrument_booking_rules`               | `lab:write`       | yes          | Set booking rules and required training for an instrument                                      |
| `set_instrument_feed_limits`                 | `lab:write`       | yes          | Set a feed's alert limits                                                                      |
| `set_instrument_gate_mode`                   | `lab:write`       | yes          | Choose what happens when someone books without training                                        |
| `set_instrument_intake_method`               | `lab:write`       | yes          | Choose how an instrument’s data arrives                                                        |
| `set_instrument_out_of_service`              | `lab:write`       | yes          | Take an instrument out of service, or return it                                                |
| `set_instrument_qualification`               | `lab:write`       | yes          | Qualify a person on an instrument                                                              |
| `set_instrument_retired`                     | `lab:write`       | yes          | Retire an instrument, or bring it back                                                         |
| `set_instrument_robot`                       | `lab:write`       | yes          | Make an instrument a robot, or change how it is reached                                        |
| `set_join_domains`                           | `lab:write`       | yes          | Set the email domains whose people can join                                                    |
| `set_lab_watcher`                            | `lab:write`       | yes          | Turn a lab watcher on or off                                                                   |
| `set_label_template_archived`                | `lab:write`       | yes          | Archive or restore a label template                                                            |
| `set_link_part`                              | `lab:write`       | yes          | Move a sample, dataset or other link to another part                                           |
| `set_material_safety`                        | `lab:write`       | yes          | Set chemical safety information                                                                |
| `set_member_username`                        | `lab:write`       | yes          | Set a member’s username                                                                        |
| `set_model_incident_log`                     | `schema:write`    | yes          | Use a record type as an incident log, or not                                                   |
| `set_model_registry`                         | `schema:write`    | yes          | Make a record type a registry, or not                                                          |
| `set_model_type`                             | `models:write`    | yes          | Change a record, project or instrument to another type in its family                           |
| `set_notification_timing`                    | `lab:write`       | yes          | Set your quiet hours and when the daily digest arrives                                         |
| `set_part_done`                              | `lab:write`       | yes          | Mark a part of an experiment done or open                                                      |
| `set_part_gate`                              | `lab:write`       | yes          | Set the rule that opens a part of an experiment                                                |
| `set_part_plan`                              | `lab:write`       | yes          | Say how long a part takes and what it needs                                                    |
| `set_parts_sign_off`                         | `lab:write`       | yes          | Require a signature on the parts of an experiment, or stop requiring it                        |
| `set_pipeline_lakehouse_sql`                 | `lab:write`       | yes          | Turn lakehouse SQL steps on or off                                                             |
| `set_pipeline_start_rules`                   | `pipelines:write` | yes          | Set a pipeline’s start rules                                                                   |
| `set_position_status`                        | `lab:write`       | yes          | Mark a box position available, quarantined or missing                                          |
| `set_project_access_defaults`                | `lab:write`       | yes          | Set the group that can view every project                                                      |
| `set_project_access_rule`                    | `lab:write`       | yes          | Give a person or a group exact permissions on a project                                        |
| `set_project_description`                    | `lab:write`       | yes          | Write or change what a project is for                                                          |
| `set_project_member`                         | `lab:write`       | yes          | Set a person’s access level on a project                                                       |
| `set_protocol_version_status`                | `lab:write`       | yes          | Change a protocol version’s status                                                             |
| `set_qc_baseline`                            | `lab:write`       | yes          | Set the control limits of a series                                                             |
| `set_record_favourite`                       | `lab:write`       | yes          | Pin or unpin something                                                                         |
| `set_recurring_schedule_paused`              | `lab:write`       | yes          | Pause or resume a recurring schedule                                                           |
| `set_registry_lot_kind`                      | `schema:write`    | yes          | Choose the record type a registry’s lots are                                                   |
| `set_registry_sameness_rule`                 | `schema:write`    | yes          | Choose the plugin rule that spots duplicates in a registry                                     |
| `set_regulated_lab`                          | `lab:write`       | yes          | Turn the regulated-lab rules on or off                                                         |
| `set_request_form`                           | `schema:write`    | yes          | Take requests on a record type, or stop                                                        |
| `set_sample_release_rules`                   | `lab:write`       | yes          | Set the checks a sample must pass before release                                               |
| `set_sample_workflow_status`                 | `lab:write`       | yes          | Publish or archive a sample workflow                                                           |
| `set_scheduler_settings`                     | `lab:write`       | yes          | Set the lab’s working hours                                                                    |
| `set_series_member_day`                      | `lab:write`       | yes          | Plan the day a series member runs                                                              |
| `set_settings_access`                        | `lab:write`       | yes          | Set what a role can do in a settings area                                                      |
| `set_step_done`                              | `lab:write`       | yes          | Finish or reopen a protocol step                                                               |
| `set_storage_location_archived`              | `lab:write`       | yes          | Take a storage location out of use, or bring it back                                           |
| `set_study_task_client_visible`              | `lab:write`       | yes          | Share a planner task with a client                                                             |
| `set_study_task_owner`                       | `lab:write`       | yes          | Set the owner of a planner task                                                                |
| `set_submit_readiness_mode`                  | `lab:write`       | yes          | Say whether open steps and a missing decision stop a submission                                |
| `set_term_list_archived`                     | `schema:write`    | yes          | Hide a shared list from new choices, or bring it back                                          |
| `set_term_retired`                           | `schema:write`    | yes          | Stop offering a term for new values, or offer it again                                         |
| `set_watcher_finding_status`                 | `lab:write`       | yes          | Dismiss or snooze a watcher finding                                                            |
| `set_workspace_group_member`                 | `lab:write`       | yes          | Add a person to a group, or take them out                                                      |
| `settings_access_level`                      | `lab:read`        | no           | See your level in a settings area                                                              |
| `share_record_with_client`                   | `lab:write`       | yes          | Share an approved record with a client’s portal                                                |
| `sheet_cell_history`                         | `sheets:read`     | no           | Changes to the cells of a sheet                                                                |
| `sheet_instance_notebook_embeddings`         | `sheets:read`     | no           | Which notebooks show a sheet                                                                   |
| `slip_experiment_part`                       | `lab:write`       | yes          | A part ran late: re-plan the rest                                                              |
| `snapshot_study_plan`                        | `lab:write`       | yes          | Snapshot a study’s plan                                                                        |
| `split_record_into_parts`                    | `lab:write`       | yes          | Split an experiment into parts                                                                 |
| `sql_access_ready`                           | `lab:read`        | no           | Check whether read-only SQL logins can be made here                                            |
| `start_connector_run`                        | `lab:write`       | yes          | Start a connector run                                                                          |
| `start_experiment`                           | `projects:write`  | yes          | Start a planned experiment                                                                     |
| `start_experiment_series`                    | `lab:write`       | yes          | Make an experiment a series                                                                    |
| `start_instrument_job`                       | `lab:write`       | yes          | Start a staged robot job                                                                       |
| `start_instrument_run`                       | `lab:write`       | yes          | Mark a run as running                                                                          |
| `start_step_timer`                           | `lab:write`       | yes          | Start a step timer                                                                             |
| `start_stocktake`                            | `lab:write`       | yes          | Start a stocktake                                                                              |
| `storage_path`                               | `lab:read`        | no           | Where a position is, as a path                                                                 |
| `study_results`                              | `datasets:read`   | no           | Every result of a study, by experiment                                                         |
| `submit_approval_request`                    | `lab:write`       | yes          | Ask for an approval                                                                            |
| `submit_lab_setup_drafts`                    | `schema:write`    | yes          | Ask for approval of every record type draft a setup import left waiting                        |
| `submit_request`                             | `lab:write`       | yes          | Send a request to the lab                                                                      |
| `suspend_member`                             | `lab:write`       | yes          | Suspend a member                                                                               |
| `track_plate_assay_qc`                       | `lab:write`       | yes          | Track the controls of a plate assay                                                            |
| `transfer_sample`                            | `lab:write`       | yes          | Move a sample to another place                                                                 |
| `transition_record_status`                   | `projects:write`  | yes          | Change a record’s status                                                                       |
| `unarchive_project`                          | `lab:write`       | yes          | Restore an archived project                                                                    |
| `unassign_protocol_training`                 | `lab:write`       | yes          | Take someone off a protocol’s training                                                         |
| `unassign_task_resource`                     | `lab:write`       | yes          | Remove a resource booking from a planner task                                                  |
| `undo_ai_change_set`                         | `lab:write`       | yes          | Undo a set of changes                                                                          |
| `undo_data_check_fix`                        | `schema:write`    | yes          | Put a fixed field back as it was                                                               |
| `unfollow_project`                           | `lab:write`       | yes          | Stop following a project                                                                       |
| `unfollow_record`                            | `lab:write`       | yes          | Stop following a record                                                                        |
| `unfreeze_analysis_block`                    | `lab:write`       | yes          | Unfreeze an analysis block                                                                     |
| `unfreeze_chart`                             | `lab:write`       | yes          | Unfreeze a chart                                                                               |
| `unshare_record_with_client`                 | `lab:write`       | yes          | Take a record out of a client’s portal                                                         |
| `update_ai_preference`                       | `lab:write`       | yes          | Change a saved preference                                                                      |
| `update_calendar_resource`                   | `lab:write`       | yes          | Rename, move or resize something that can be booked                                            |
| `update_connector`                           | `lab:write`       | yes          | Change, pause or archive a connector                                                           |
| `update_custom_role`                         | `lab:write`       | yes          | Rename a custom role or change its description                                                 |
| `update_experiment_part`                     | `lab:write`       | yes          | Change a part of an experiment                                                                 |
| `update_instrument`                          | `lab:write`       | yes          | Change an instrument’s name, type, make, model, serial or place                                |
| `update_instrument_connection`               | `lab:write`       | yes          | Report whether an instrument is connected                                                      |
| `update_milestone_template`                  | `projects:write`  | yes          | Change a milestone template                                                                    |
| `update_model_field`                         | `schema:write`    | yes          | Change a field                                                                                 |
| `update_model_field_option`                  | `schema:write`    | yes          | Rename or move a choice on a category field                                                    |
| `update_model_rule`                          | `schema:write`    | yes          | Change a rule on a record type                                                                 |
| `update_notebook_template_version`           | `schema:write`    | yes          | Change a draft version of a notebook template                                                  |
| `update_pipeline_connection`                 | `admin:write`     | yes          | Change a pipeline connection                                                                   |
| `update_pipeline_definition`                 | `pipelines:write` | yes          | Change or retire a pipeline                                                                    |
| `update_pipeline_schedule`                   | `pipelines:write` | yes          | Change or pause a pipeline schedule                                                            |
| `update_plate_run`                           | `lab:write`       | yes          | Change a plate run                                                                             |
| `update_project_choices`                     | `lab:write`       | yes          | Change the modality and stage choices projects offer                                           |
| `update_project_details`                     | `lab:write`       | yes          | Change a project’s name, client, lead and other details                                        |
| `update_project_settings`                    | `lab:write`       | yes          | Change the review and sharing rules of a project                                               |
| `update_qc_series`                           | `lab:write`       | yes          | Change a quality control series                                                                |
| `update_recurring_schedule`                  | `lab:write`       | yes          | Change how a repeat runs from now on                                                           |
| `update_report_definition`                   | `lab:write`       | yes          | Change a report                                                                                |
| `update_report_section`                      | `lab:write`       | yes          | Change a report section                                                                        |
| `update_saved_search`                        | `projects:write`  | yes          | Rename or share a saved search                                                                 |
| `update_sheet_definition`                    | `schema:write`    | yes          | Rename or describe a sheet layout                                                              |
| `update_sheet_definition_draft`              | `schema:write`    | yes          | Change a draft version of a sheet layout                                                       |
| `update_shipment`                            | `lab:write`       | yes          | Edit a shipment                                                                                |
| `update_storage_location`                    | `lab:write`       | yes          | Rename or change a storage location                                                            |
| `update_study_deliverable`                   | `lab:write`       | yes          | Change a planner deliverable                                                                   |
| `update_study_workstream`                    | `projects:write`  | yes          | Rename or recolour a phase                                                                     |
| `update_term`                                | `schema:write`    | yes          | Rename a term, change its order, or link it to a public term                                   |
| `update_term_list`                           | `schema:write`    | yes          | Rename a shared list or change its description                                                 |
| `update_webhook_subscription`                | `webhooks:write`  | yes          | Change a webhook subscription                                                                  |
| `update_workspace_ai_feature_flags`          | `lab:write`       | yes          | Change which AI features are switched on                                                       |
| `update_workspace_ai_settings`               | `lab:write`       | yes          | Change the workspace’s AI settings                                                             |
| `update_workspace_data_access_roles`         | `lab:write`       | yes          | Choose which roles have data access                                                            |
| `update_workspace_general`                   | `lab:write`       | yes          | Change the site name, time zone and formats                                                    |
| `update_workspace_id_prefixes`               | `lab:write`       | yes          | Change the identifier prefix of each kind of record                                            |
| `update_workspace_name`                      | `lab:write`       | yes          | Rename the workspace                                                                           |
| `update_workspace_publication_policy`        | `lab:write`       | yes          | Say whether publishing needs approval                                                          |
| `update_workspace_settings`                  | `lab:write`       | yes          | Change registration, review, signature and editing rules                                       |
| `update_workspace_unit`                      | `schema:write`    | yes          | Change a unit you added                                                                        |
| `upgrade_record_model_record`                | `projects:write`  | yes          | Move one record onto a newer version of its type                                               |
| `validate_report`                            | `lab:read`        | no           | Check a report                                                                                 |
| `verify_audit_chain`                         | `lab:read`        | no           | Check that no audit entry was changed or removed                                               |
| `withdraw_approval_request`                  | `lab:write`       | yes          | Withdraw an approval request                                                                   |
| `withdraw_sample`                            | `lab:write`       | yes          | Take a portion of a sample for an experiment                                                   |
| `workspace_groups_list`                      | `lab:read`        | no           | List the groups and their members                                                              |
| `workspace_member_status`                    | `lab:read`        | no           | See when each member was last active                                                           |
| `workspace_members_list`                     | `lab:read`        | no           | List the members of the workspace                                                              |
| `workspace_project_access_rules`             | `lab:read`        | no           | List the access rules of every project                                                         |
