# Event reference

Every event Sheetbase can emit, by name, grouped by the first part of the
name. Generated from the event catalogue
(`src/lib/event-catalogue.ts`) by `pnpm docs:events`; do not edit by hand.
[Event catalogue](event-catalogue.md) explains the envelope, ordering and
versioning, and what each family means.

426 events, 422 of them deliverable to a webhook.

**Delivered to.** `webhook` events can be subscribed to when you set up a
webhook (by the name below, or by its wire alias). `stream` events come over
the replayable event stream. `pipeline` events can start a pipeline. `none yet`
names are reserved or not surfaced outside the app yet.

**Status.** `stable` is safe to build on. `provisional` may change shape.
`reserved` is never sent: the name is held so it cannot be reused.

## `agent.*`

| Event                             | Wire alias | Status | Delivered to              | What happened                                     |
| --------------------------------- | ---------- | ------ | ------------------------- | ------------------------------------------------- |
| `agent.action.completed`          |            | stable | webhook, stream           | An agent’s action is run                          |
| `agent.action.decided`            |            | stable | webhook, stream           | An agent’s action is approved or rejected         |
| `agent.action.requested`          |            | stable | webhook, stream           | An agent asks to take an action                   |
| `agent.disabled`                  |            | stable | webhook, stream, pipeline | An agent is switched off                          |
| `agent.enabled`                   |            | stable | webhook, stream, pipeline | An agent is switched on                           |
| `agent.operation_policy.created`  |            | stable | webhook, stream, pipeline | An agent may run a kind of draft itself           |
| `agent.operation_policy.disabled` |            | stable | webhook, stream, pipeline | An agent may no longer run a kind of draft itself |
| `agent.policy.changed`            |            | stable | webhook, stream           | What agents may do changes                        |
| `agent.proposal.created`          |            | stable | webhook, stream, pipeline | An agent proposes a change                        |
| `agent.proposal.updated`          |            | stable | webhook, stream, pipeline | An agent’s proposal moves on                      |
| `agent.signed_policy.changed`     |            | stable | webhook, stream, pipeline | An agent’s signed policy changes                  |
| `agent.workflow.created`          |            | stable | webhook, stream, pipeline | An agent starts a workflow                        |
| `agent.workflow.updated`          |            | stable | webhook, stream, pipeline | An agent workflow moves on                        |

## `ai.*`

| Event                   | Wire alias | Status | Delivered to              | What happened                             |
| ----------------------- | ---------- | ------ | ------------------------- | ----------------------------------------- |
| `ai.eval.completed`     |            | stable | webhook, stream           | The assistant checks finish               |
| `ai.preference.deleted` |            | stable | webhook, stream, pipeline | A preference for the assistant is removed |
| `ai.preference.saved`   |            | stable | webhook, stream, pipeline | A preference is saved for the assistant   |
| `ai.preference.updated` |            | stable | webhook, stream, pipeline | A preference for the assistant is changed |

## `analysis.*`

| Event                        | Wire alias | Status | Delivered to              | What happened                      |
| ---------------------------- | ---------- | ------ | ------------------------- | ---------------------------------- |
| `analysis.added_to_notebook` |            | stable | webhook, stream, pipeline | An analysis is added to a notebook |

## `analysis_view.*`

| Event                   | Wire alias | Status | Delivered to              | What happened                   |
| ----------------------- | ---------- | ------ | ------------------------- | ------------------------------- |
| `analysis_view.created` |            | stable | webhook, stream, pipeline | An analysis view is saved       |
| `analysis_view.deleted` |            | stable | webhook, stream, pipeline | An analysis view is deleted     |
| `analysis_view.updated` |            | stable | webhook, stream, pipeline | An analysis view is saved again |

## `approval.*`

| Event                | Wire alias | Status | Delivered to              | What happened                       |
| -------------------- | ---------- | ------ | ------------------------- | ----------------------------------- |
| `approval.approved`  |            | stable | webhook, stream           | An approval is granted              |
| `approval.requested` |            | stable | webhook, stream, pipeline | An approval is requested            |
| `approval.returned`  |            | stable | webhook, stream           | An approval is returned for changes |
| `approval.withdrawn` |            | stable | webhook, stream           | An approval request is withdrawn    |

## `assistant.*`

| Event                            | Wire alias | Status | Delivered to              | What happened                               |
| -------------------------------- | ---------- | ------ | ------------------------- | ------------------------------------------- |
| `assistant.changes.undone`       |            | stable | webhook, stream, pipeline | Changes made by the assistant are undone    |
| `assistant.conversation.created` |            | stable | webhook, stream, pipeline | A conversation is started on the Agent page |
| `assistant.conversation.deleted` |            | stable | webhook, stream, pipeline | A conversation is deleted on the Agent page |

## `audit.*`

| Event            | Wire alias | Status | Delivered to              | What happened            |
| ---------------- | ---------- | ------ | ------------------------- | ------------------------ |
| `audit.verified` |            | stable | webhook, stream, pipeline | The audit log is checked |

## `background_task.*`

| Event                      | Wire alias | Status | Delivered to              | What happened                                    |
| -------------------------- | ---------- | ------ | ------------------------- | ------------------------------------------------ |
| `background_task.finished` |            | stable | webhook, stream, pipeline | A background task finishes or is stopped         |
| `background_task.started`  |            | stable | webhook, stream, pipeline | A bulk change is queued to run in the background |

## `booking.*`

| Event               | Wire alias | Status | Delivered to              | What happened          |
| ------------------- | ---------- | ------ | ------------------------- | ---------------------- |
| `booking.cancelled` |            | stable | webhook, stream, pipeline | A booking is cancelled |
| `booking.created`   |            | stable | webhook, stream, pipeline | A booking is made      |
| `booking.updated`   |            | stable | webhook, stream, pipeline | A booking is changed   |

## `client.*`

| Event                    | Wire alias | Status | Delivered to              | What happened          |
| ------------------------ | ---------- | ------ | ------------------------- | ---------------------- |
| `client.archived`        |            | stable | webhook, stream, pipeline | Client archived        |
| `client.created`         |            | stable | webhook, stream, pipeline | Client created         |
| `client.message_posted`  |            | stable | webhook, stream, pipeline | Client message posted  |
| `client.record_shared`   |            | stable | webhook, stream, pipeline | Client record shared   |
| `client.record_unshared` |            | stable | webhook, stream, pipeline | Client record unshared |
| `client.restored`        |            | stable | webhook, stream, pipeline | Client restored        |
| `client.updated`         |            | stable | webhook, stream, pipeline | Client updated         |

## `code_cell.*`

| Event                  | Wire alias | Status | Delivered to              | What happened                 |
| ---------------------- | ---------- | ------ | ------------------------- | ----------------------------- |
| `code_cell.reproduced` |            | stable | webhook, stream, pipeline | A code cell run is reproduced |
| `code_cell.run`        |            | stable | webhook, stream, pipeline | A code cell is run            |

## `comment.*`

| Event              | Wire alias | Status | Delivered to              | What happened        |
| ------------------ | ---------- | ------ | ------------------------- | -------------------- |
| `comment.created`  |            | stable | webhook, stream, pipeline | Comment created      |
| `comment.deleted`  |            | stable | webhook, stream, pipeline | A comment is deleted |
| `comment.edited`   |            | stable | webhook, stream, pipeline | A comment is edited  |
| `comment.reopened` |            | stable | webhook, stream, pipeline | Comment reopened     |
| `comment.resolved` |            | stable | webhook, stream, pipeline | Comment resolved     |

## `compound.*`

| Event                | Wire alias | Status | Delivered to              | What happened                |
| -------------------- | ---------- | ------ | ------------------------- | ---------------------------- |
| `compound.lot_added` |            | stable | webhook, stream, pipeline | A lot is added to a compound |

## `connector.*`

| Event                     | Wire alias | Status | Delivered to              | What happened            |
| ------------------------- | ---------- | ------ | ------------------------- | ------------------------ |
| `connector.created`       |            | stable | webhook, stream, pipeline | A connector is added     |
| `connector.deleted`       |            | stable | webhook, stream, pipeline | A connector is deleted   |
| `connector.run.completed` |            | stable | webhook, stream, pipeline | A connector run finishes |
| `connector.run.failed`    |            | stable | webhook, stream, pipeline | A connector run fails    |
| `connector.run.started`   |            | stable | webhook, stream, pipeline | A connector run starts   |
| `connector.updated`       |            | stable | webhook, stream, pipeline | A connector is changed   |

## `contract.*`

| Event                      | Wire alias | Status | Delivered to              | What happened                |
| -------------------------- | ---------- | ------ | ------------------------- | ---------------------------- |
| `contract.breached`        |            | stable | webhook, stream, pipeline | A data contract is breached  |
| `contract.check.completed` |            | stable | webhook, stream, pipeline | A data contract is checked   |
| `contract.created`         |            | stable | webhook, stream, pipeline | A data contract is made      |
| `contract.deleted`         |            | stable | webhook, stream, pipeline | A data contract is deleted   |
| `contract.restored`        |            | stable | webhook, stream, pipeline | A data contract passes again |
| `contract.updated`         |            | stable | webhook, stream, pipeline | A data contract is changed   |

## `custom_role.*`

| Event                 | Wire alias | Status | Delivered to              | What happened            |
| --------------------- | ---------- | ------ | ------------------------- | ------------------------ |
| `custom_role.created` |            | stable | webhook, stream, pipeline | A custom role is made    |
| `custom_role.deleted` |            | stable | webhook, stream, pipeline | A custom role is deleted |
| `custom_role.updated` |            | stable | webhook, stream, pipeline | A custom role is changed |

## `data_check.*`

| Event                   | Wire alias | Status | Delivered to              | What happened                        |
| ----------------------- | ---------- | ------ | ------------------------- | ------------------------------------ |
| `data_check.dismissed`  |            | stable | webhook, stream, pipeline | A data check finding is dismissed    |
| `data_check.fix_undone` |            | stable | webhook, stream, pipeline | A data check fix is undone           |
| `data_check.fixed`      |            | stable | webhook, stream, pipeline | A data check finding is fixed        |
| `data_check.restored`   |            | stable | webhook, stream, pipeline | A data check finding is brought back |

## `dataset.*`

| Event                        | Wire alias | Status | Delivered to              | What happened                |
| ---------------------------- | ---------- | ------ | ------------------------- | ---------------------------- |
| `dataset.archived`           |            | stable | webhook, stream, pipeline | A Dataset is archived        |
| `dataset.created`            |            | stable | webhook, stream, pipeline | A Dataset is created         |
| `dataset.restored`           |            | stable | webhook, stream, pipeline | A Dataset is restored        |
| `dataset.updated`            |            | stable | webhook, stream, pipeline | A Dataset is edited          |
| `dataset.value.flag_cleared` |            | stable | webhook, stream, pipeline | Dataset value flag cleared   |
| `dataset.value.flagged`      |            | stable | webhook, stream, pipeline | Dataset value flagged        |
| `dataset.version.kept`       |            | stable | webhook, stream, pipeline | Dataset version kept         |
| `dataset.versioned`          |            | stable | webhook, stream, pipeline | A Dataset gets a new version |

## `eln.*`

| Event          | Wire alias | Status | Delivered to              | What happened                           |
| -------------- | ---------- | ------ | ------------------------- | --------------------------------------- |
| `eln.imported` |            | stable | webhook, stream, pipeline | Notebooks are imported from another ELN |

## `experiment.*`

| Event                              | Wire alias | Status | Delivered to              | What happened                                          |
| ---------------------------------- | ---------- | ------ | ------------------------- | ------------------------------------------------------ |
| `experiment.gate_opened`           |            | stable | webhook, stream, pipeline | A gate in an experiment opens                          |
| `experiment.gate_overridden`       |            | stable | webhook, stream, pipeline | A gate in an experiment is gone past                   |
| `experiment.part_amended`          |            | stable | webhook, stream, pipeline | A signed part of an experiment is reopened to amend it |
| `experiment.part_completed`        |            | stable | webhook, stream, pipeline | A part of an experiment is finished                    |
| `experiment.part_countersigned`    |            | stable | webhook, stream, pipeline | A part of an experiment is countersigned               |
| `experiment.part_created`          |            | stable | webhook, stream, pipeline | A part is added to an experiment                       |
| `experiment.part_opened`           |            | stable | webhook, stream, pipeline | A part of an experiment opens                          |
| `experiment.part_reopened`         |            | stable | webhook, stream, pipeline | A part of an experiment is reopened                    |
| `experiment.part_signed`           |            | stable | webhook, stream, pipeline | A part of an experiment is signed off                  |
| `experiment.series_member_added`   |            | stable | webhook, stream, pipeline | An experiment is added to a series                     |
| `experiment.series_member_removed` |            | stable | webhook, stream, pipeline | An experiment is taken out of a series                 |

## `extension.*`

| Event                           | Wire alias | Status | Delivered to              | What happened                             |
| ------------------------------- | ---------- | ------ | ------------------------- | ----------------------------------------- |
| `extension.disabled`            |            | stable | webhook, stream, pipeline | A plugin is switched off                  |
| `extension.enabled`             |            | stable | webhook, stream, pipeline | A plugin is switched on                   |
| `extension.field_type.applied`  |            | stable | webhook, stream           | Extension field type applied              |
| `extension.field_type.removed`  |            | stable | webhook, stream           | Extension field type removed              |
| `extension.installed`           |            | stable | webhook, stream, pipeline | A plugin is installed                     |
| `extension.invoked`             |            | stable | webhook, stream           | Extension invoked                         |
| `extension.removed`             |            | stable | webhook, stream, pipeline | A plugin is removed                       |
| `extension.settings.changed`    |            | stable | webhook, stream           | Extension settings changed                |
| `extension.setup.applied`       |            | stable | webhook, stream, pipeline | A plugin’s setup is applied               |
| `extension.trusted_key.added`   |            | stable | webhook, stream, pipeline | A plugin signing key is trusted           |
| `extension.trusted_key.removed` |            | stable | webhook, stream, pipeline | A plugin signing key is no longer trusted |
| `extension.updated`             |            | stable | webhook, stream, pipeline | A plugin is updated                       |

## `file.*`

| Event                | Wire alias | Status | Delivered to              | What happened      |
| -------------------- | ---------- | ------ | ------------------------- | ------------------ |
| `file.deleted`       |            | stable | webhook, stream, pipeline | File deleted       |
| `file.quarantined`   |            | stable | webhook, stream, pipeline | File quarantined   |
| `file.renamed`       |            | stable | webhook, stream, pipeline | File renamed       |
| `file.restored`      |            | stable | webhook, stream, pipeline | File restored      |
| `file.uploaded`      |            | stable | webhook, stream, pipeline | File uploaded      |
| `file.version.added` |            | stable | webhook, stream, pipeline | File version added |

## `folder.*`

| Event                | Wire alias | Status | Delivered to              | What happened             |
| -------------------- | ---------- | ------ | ------------------------- | ------------------------- |
| `folder.created`     |            | stable | webhook, stream, pipeline | A folder is made          |
| `folder.deleted`     |            | stable | webhook, stream, pipeline | A folder is deleted       |
| `folder.items_moved` |            | stable | webhook, stream, pipeline | Work is filed in a folder |
| `folder.updated`     |            | stable | webhook, stream, pipeline | A folder is renamed       |

## `import.*`

| Event                    | Wire alias | Status | Delivered to              | What happened              |
| ------------------------ | ---------- | ------ | ------------------------- | -------------------------- |
| `import.committed`       |            | stable | webhook, stream, pipeline | A data import is committed |
| `import.created`         |            | stable | webhook, stream, pipeline | A data import starts       |
| `import.failed`          |            | stable | webhook, stream, pipeline | A data import fails        |
| `import.file.added`      |            | stable | webhook, stream, pipeline | Import file added          |
| `import.file.read`       |            | stable | webhook, stream, pipeline | Import file read           |
| `import.file.unreadable` |            | stable | webhook, stream, pipeline | Import file unreadable     |

## `incident.*`

| Event               | Wire alias | Status | Delivered to              | What happened           |
| ------------------- | ---------- | ------ | ------------------------- | ----------------------- |
| `incident.reported` |            | stable | webhook, stream, pipeline | An incident is reported |

## `instrument.*`

| Event                                     | Wire alias | Status | Delivered to              | What happened                                 |
| ----------------------------------------- | ---------- | ------ | ------------------------- | --------------------------------------------- |
| `instrument.back_in_service`              |            | stable | webhook, stream, pipeline | An instrument is back in service              |
| `instrument.calibrated`                   |            | stable | webhook, stream, pipeline | An instrument is calibrated                   |
| `instrument.created`                      |            | stable | webhook, stream, pipeline | An instrument is added                        |
| `instrument.job.cancelled`                |            | stable | webhook, stream, pipeline | A robot job is cancelled                      |
| `instrument.job.completed`                |            | stable | webhook, stream, pipeline | A robot job finishes                          |
| `instrument.job.failed`                   |            | stable | webhook, stream, pipeline | A robot job fails                             |
| `instrument.job.queued`                   |            | stable | webhook, stream, pipeline | A worklist is queued for a robot              |
| `instrument.job.staged`                   |            | stable | webhook, stream, pipeline | A robot has a job waiting for Start           |
| `instrument.job.started`                  |            | stable | webhook, stream, pipeline | A robot job is started                        |
| `instrument.out_of_service`               |            | stable | webhook, stream, pipeline | An instrument is taken out of service         |
| `instrument.qualification_request_closed` |            | stable | webhook, stream, pipeline | A request to be qualified is closed           |
| `instrument.qualification_requested`      |            | stable | webhook, stream, pipeline | Someone asks to be qualified on an instrument |
| `instrument.qualification_revoked`        |            | stable | webhook, stream, pipeline | A qualification on an instrument is removed   |
| `instrument.qualification_set`            |            | stable | webhook, stream, pipeline | Someone is qualified on an instrument         |
| `instrument.rate_removed`                 |            | stable | webhook, stream           | An instrument stops being charged for         |
| `instrument.rate_set`                     |            | stable | webhook, stream           | An instrument’s rate is set                   |
| `instrument.raw_file.added`               |            | stable | webhook, stream, pipeline | Instrument raw file added                     |
| `instrument.reading.back_in_range`        |            | stable | webhook, stream           | An instrument reading is back in range        |
| `instrument.reading.out_of_limits`        |            | stable | webhook, stream           | An instrument reading goes out of limits      |
| `instrument.reinstated`                   |            | stable | webhook, stream, pipeline | A retired instrument is brought back          |
| `instrument.retired`                      |            | stable | webhook, stream, pipeline | An instrument is retired                      |
| `instrument.run.completed`                |            | stable | webhook, stream, pipeline | An instrument run finishes                    |
| `instrument.run.converted`                |            | stable | webhook, stream, pipeline | An instrument file is converted to Allotrope  |
| `instrument.run.created`                  |            | stable | webhook, stream, pipeline | An instrument run starts                      |
| `instrument.run.failed`                   |            | stable | webhook, stream, pipeline | An instrument run fails                       |
| `instrument.updated`                      |            | stable | webhook, stream, pipeline | An instrument is renamed or moved             |

## `intake.*`

| Event             | Wire alias | Status | Delivered to              | What happened   |
| ----------------- | ---------- | ------ | ------------------------- | --------------- |
| `intake.failed`   |            | stable | webhook, stream, pipeline | Intake failed   |
| `intake.resolved` |            | stable | webhook, stream, pipeline | Intake resolved |

## `lab_move.*`

| Event               | Wire alias | Status | Delivered to              | What happened               |
| ------------------- | ---------- | ------ | ------------------------- | --------------------------- |
| `lab_move.finished` |            | stable | webhook, stream, pipeline | A lab move finishes         |
| `lab_move.progress` |            | stable | webhook, stream, pipeline | A lab move saves more items |
| `lab_move.started`  |            | stable | webhook, stream, pipeline | A lab move starts           |
| `lab_move.undone`   |            | stable | webhook, stream, pipeline | A lab move is undone        |

## `lab_setup.*`

| Event                | Wire alias | Status | Delivered to              | What happened                |
| -------------------- | ---------- | ------ | ------------------------- | ---------------------------- |
| `lab_setup.imported` |            | stable | webhook, stream, pipeline | A lab setup file is imported |

## `label.*`

| Event                    | Wire alias | Status | Delivered to              | What happened          |
| ------------------------ | ---------- | ------ | ------------------------- | ---------------------- |
| `label.template.created` |            | stable | webhook, stream, pipeline | Label template created |
| `label.template.updated` |            | stable | webhook, stream, pipeline | Label template updated |

## `lake.*`

| Event                   | Wire alias | Status | Delivered to    | What happened                    |
| ----------------------- | ---------- | ------ | --------------- | -------------------------------- |
| `lake.settings.updated` |            | stable | webhook, stream | Open tables are turned on or off |
| `lake.table.updated`    |            | stable | webhook, stream | An open table is refreshed       |

## `legal_hold.*`

| Event                 | Wire alias | Status | Delivered to    | What happened            |
| --------------------- | ---------- | ------ | --------------- | ------------------------ |
| `legal_hold.created`  |            | stable | webhook, stream | A legal hold is placed   |
| `legal_hold.released` |            | stable | webhook, stream | A legal hold is released |

## `lineage.*`

| Event                      | Wire alias | Status      | Delivered to    | What happened                      |
| -------------------------- | ---------- | ----------- | --------------- | ---------------------------------- |
| `lineage.delivery_failed`  |            | stable      | webhook, stream | A lineage event can’t be delivered |
| `lineage.endpoint.created` |            | provisional | stream          | A lineage endpoint is added        |
| `lineage.endpoint.updated` |            | stable      | webhook, stream | A lineage endpoint changes         |

## `measurement_table.*`

| Event                                 | Wire alias | Status | Delivered to              | What happened                       |
| ------------------------------------- | ---------- | ------ | ------------------------- | ----------------------------------- |
| `measurement_table.created`           |            | stable | webhook, stream, pipeline | Measurement table created           |
| `measurement_table.restored`          |            | stable | webhook, stream, pipeline | Measurement table restored          |
| `measurement_table.retired`           |            | stable | webhook, stream, pipeline | Measurement table retired           |
| `measurement_table.updated`           |            | stable | webhook, stream, pipeline | Measurement table updated           |
| `measurement_table.version.created`   |            | stable | webhook, stream, pipeline | Measurement table version created   |
| `measurement_table.version.deleted`   |            | stable | webhook, stream, pipeline | Measurement table version deleted   |
| `measurement_table.version.published` |            | stable | webhook, stream, pipeline | Measurement table version published |
| `measurement_table.version.updated`   |            | stable | webhook, stream, pipeline | Measurement table version updated   |

## `member.*`

| Event                           | Wire alias | Status | Delivered to              | What happened                           |
| ------------------------------- | ---------- | ------ | ------------------------- | --------------------------------------- |
| `member.absence_cancelled`      |            | stable | webhook, stream           | Member absence cancelled                |
| `member.absence_set`            |            | stable | webhook, stream           | Member absence set                      |
| `member.custom_role_changed`    |            | stable | webhook, stream, pipeline | Someone is given or loses a custom role |
| `member.deprovisioned`          |            | stable | webhook, stream           | Member deprovisioned                    |
| `member.directory_updated`      |            | stable | webhook, stream           | Member directory updated                |
| `member.joined`                 |            | stable | webhook, stream, pipeline | Member joined                           |
| `member.passkey_added`          |            | stable | webhook, stream           | Member passkey added                    |
| `member.passkey_removed`        |            | stable | webhook, stream           | Member passkey removed                  |
| `member.provisioned`            |            | stable | webhook, stream           | Member provisioned                      |
| `member.reactivated`            |            | stable | webhook, stream           | Member reactivated                      |
| `member.reinstated`             |            | stable | webhook, stream, pipeline | Member reinstated                       |
| `member.removed`                |            | stable | webhook, stream, pipeline | Member removed                          |
| `member.role_changed`           |            | stable | webhook, stream, pipeline | Member role changed                     |
| `member.role_changed_by_groups` |            | stable | webhook, stream           | Member role changed by groups           |
| `member.suspended`              |            | stable | webhook, stream, pipeline | Member suspended                        |
| `member.work_handed_over`       |            | stable | webhook, stream           | Member work handed over                 |

## `milestone_template.*`

| Event                        | Wire alias | Status | Delivered to              | What happened                              |
| ---------------------------- | ---------- | ------ | ------------------------- | ------------------------------------------ |
| `milestone_template.applied` |            | stable | webhook, stream, pipeline | A milestone template is added to a project |
| `milestone_template.created` |            | stable | webhook, stream, pipeline | A milestone template is made               |
| `milestone_template.deleted` |            | stable | webhook, stream, pipeline | A milestone template is deleted            |
| `milestone_template.updated` |            | stable | webhook, stream, pipeline | A milestone template is changed            |

## `model.*`

| Event                        | Wire alias | Status | Delivered to              | What happened                             |
| ---------------------------- | ---------- | ------ | ------------------------- | ----------------------------------------- |
| `model.created`              |            | stable | webhook, stream, pipeline | A record type is added                    |
| `model.field.created`        |            | stable | webhook, stream, pipeline | A field is added to a record type         |
| `model.field.option.created` |            | stable | webhook, stream, pipeline | Model field option created                |
| `model.field.option.updated` |            | stable | webhook, stream, pipeline | Model field option updated                |
| `model.field.updated`        |            | stable | webhook, stream, pipeline | A field of a record type is changed       |
| `model.link_rule.removed`    |            | stable | webhook, stream, pipeline | Model link rule removed                   |
| `model.link_rule.set`        |            | stable | webhook, stream, pipeline | Model link rule set                       |
| `model.rule.created`         |            | stable | webhook, stream, pipeline | Model rule created                        |
| `model.rule.removed`         |            | stable | webhook, stream, pipeline | Model rule removed                        |
| `model.rule.updated`         |            | stable | webhook, stream, pipeline | Model rule updated                        |
| `model.updated`              |            | stable | webhook, stream, pipeline | A record type is changed                  |
| `model.version.created`      |            | stable | webhook, stream, pipeline | A new version of a record type is started |
| `model.version.discarded`    |            | stable | webhook, stream, pipeline | Model version discarded                   |
| `model.version.published`    |            | stable | webhook, stream, pipeline | A version of a record type is published   |

## `notebook.*`

| Event                                 | Wire alias                    | Status   | Delivered to              | What happened                          |
| ------------------------------------- | ----------------------------- | -------- | ------------------------- | -------------------------------------- |
| `notebook.amended`                    |                               | reserved | webhook, stream           | Notebook amended                       |
| `notebook.submitted`                  |                               | stable   | webhook, stream, pipeline | A notebook is submitted for review     |
| `notebook.template.created`           | `notebook_template.created`   | stable   | webhook, stream, pipeline | A notebook template is created         |
| `notebook.template.updated`           | `notebook_template.updated`   | stable   | webhook, stream, pipeline | A notebook template is edited          |
| `notebook.template.version.published` |                               | stable   | webhook, stream, pipeline | Notebook template version published    |
| `notebook.template.version.retired`   |                               | stable   | webhook, stream, pipeline | Notebook template version retired      |
| `notebook.template.versioned`         | `notebook_template.versioned` | stable   | webhook, stream, pipeline | A notebook template gets a new version |

## `ontology.*`

| Event                       | Wire alias | Status | Delivered to    | What happened                       |
| --------------------------- | ---------- | ------ | --------------- | ----------------------------------- |
| `ontology.settings.updated` |            | stable | webhook, stream | Ontology lookup is turned on or off |
| `ontology.term.linked`      |            | stable | webhook, stream | A standard term is attached         |
| `ontology.term.unlinked`    |            | stable | webhook, stream | A standard term is removed          |

## `order.*`

| Event                 | Wire alias | Status | Delivered to    | What happened               |
| --------------------- | ---------- | ------ | --------------- | --------------------------- |
| `order.price_removed` |            | stable | webhook, stream | An order’s price is removed |
| `order.priced`        |            | stable | webhook, stream | An order’s price is set     |

## `parser.*`

| Event                     | Wire alias | Status | Delivered to              | What happened                |
| ------------------------- | ---------- | ------ | ------------------------- | ---------------------------- |
| `parser.created`          |            | stable | webhook, stream, pipeline | A parser is added            |
| `parser.deleted`          |            | stable | webhook, stream, pipeline | A parser is deleted          |
| `parser.version.approved` |            | stable | webhook, stream, pipeline | A parser version is approved |
| `parser.version.created`  |            | stable | webhook, stream, pipeline | A parser gets a new version  |
| `parser.version.retired`  |            | stable | webhook, stream, pipeline | A parser version is retired  |

## `pipeline.*`

| Event                            | Wire alias | Status | Delivered to              | What happened                     |
| -------------------------------- | ---------- | ------ | ------------------------- | --------------------------------- |
| `pipeline.created`               |            | stable | webhook, stream, pipeline | A pipeline is created             |
| `pipeline.deleted`               |            | stable | webhook, stream, pipeline | A pipeline is deleted             |
| `pipeline.inbox_item.created`    |            | stable | webhook, stream, pipeline | Pipeline inbox item created       |
| `pipeline.lakehouse_sql.updated` |            | stable | webhook, stream           | Lakehouse SQL is switched         |
| `pipeline.parameter_set.created` |            | stable | webhook, stream, pipeline | A parameter set is made           |
| `pipeline.parameter_set.deleted` |            | stable | webhook, stream, pipeline | A parameter set is deleted        |
| `pipeline.parameter_set.updated` |            | stable | webhook, stream, pipeline | A parameter set is changed        |
| `pipeline.remote_job.failed`     |            | stable | webhook, stream, pipeline | A cluster job fails               |
| `pipeline.remote_job.submitted`  |            | stable | webhook, stream, pipeline | A job is sent to the cluster      |
| `pipeline.remote_job.succeeded`  |            | stable | webhook, stream, pipeline | A cluster job finishes            |
| `pipeline.run.cancelled`         |            | stable | webhook, stream, pipeline | A pipeline run is cancelled       |
| `pipeline.run.created`           |            | stable | webhook, stream, pipeline | A pipeline run starts             |
| `pipeline.run.failed`            |            | stable | webhook, stream, pipeline | A pipeline run fails              |
| `pipeline.run.reproduced`        |            | stable | webhook, stream           | A pipeline run is reproduced      |
| `pipeline.run.succeeded`         |            | stable | webhook, stream, pipeline | A pipeline run succeeds           |
| `pipeline.run.updated`           |            | stable | webhook, stream, pipeline | A pipeline run resumes            |
| `pipeline.run.waiting`           |            | stable | webhook, stream, pipeline | A pipeline run waits for a person |
| `pipeline.schedule.created`      |            | stable | webhook, stream, pipeline | A pipeline schedule is added      |
| `pipeline.schedule.deleted`      |            | stable | webhook, stream, pipeline | A pipeline schedule is deleted    |
| `pipeline.schedule.updated`      |            | stable | webhook, stream, pipeline | A pipeline schedule changes       |
| `pipeline.updated`               |            | stable | webhook, stream, pipeline | A pipeline is renamed or retired  |
| `pipeline.version.created`       |            | stable | webhook, stream, pipeline | A pipeline draft is saved         |
| `pipeline.version.published`     |            | stable | webhook, stream, pipeline | A pipeline version is published   |
| `pipeline.version.retired`       |            | stable | webhook, stream, pipeline | A pipeline version is retired     |
| `pipeline.version.updated`       |            | stable | webhook, stream, pipeline | A pipeline draft is changed       |

## `pipeline_connection.*`

| Event                         | Wire alias | Status | Delivered to              | What happened                     |
| ----------------------------- | ---------- | ------ | ------------------------- | --------------------------------- |
| `pipeline_connection.created` |            | stable | webhook, stream, pipeline | A pipeline connection is approved |
| `pipeline_connection.deleted` |            | stable | webhook, stream, pipeline | A pipeline connection is removed  |
| `pipeline_connection.updated` |            | stable | webhook, stream, pipeline | A pipeline connection is changed  |

## `plate_design.*`

| Event                            | Wire alias | Status | Delivered to              | What happened                  |
| -------------------------------- | ---------- | ------ | ------------------------- | ------------------------------ |
| `plate_design.assay_setup_saved` |            | stable | webhook, stream, pipeline | Plate design assay setup saved |
| `plate_design.created`           |            | stable | webhook, stream, pipeline | A plate design is started      |
| `plate_design.updated`           |            | stable | webhook, stream, pipeline | A plate design is changed      |

## `plate_layout_template.*`

| Event                           | Wire alias | Status | Delivered to              | What happened                      |
| ------------------------------- | ---------- | ------ | ------------------------- | ---------------------------------- |
| `plate_layout_template.created` |            | stable | webhook, stream, pipeline | A plate layout template is saved   |
| `plate_layout_template.updated` |            | stable | webhook, stream, pipeline | A plate layout template is changed |

## `plate_run.*`

| Event                              | Wire alias | Status | Delivered to              | What happened                             |
| ---------------------------------- | ---------- | ------ | ------------------------- | ----------------------------------------- |
| `plate_run.analysed`               |            | stable | webhook, stream           | A plate run is analysed                   |
| `plate_run.archived`               |            | stable | webhook, stream           | A plate run is archived                   |
| `plate_run.created`                |            | stable | webhook, stream           | A plate run is added                      |
| `plate_run.linked`                 |            | stable | webhook, stream, pipeline | A plate run is added to an experiment     |
| `plate_run.measurements_published` |            | stable | webhook, stream, pipeline | Plate run measurements published          |
| `plate_run.unlinked`               |            | stable | webhook, stream, pipeline | A plate run is taken out of an experiment |

## `plate_worklist.*`

| Event                      | Wire alias | Status | Delivered to    | What happened                          |
| -------------------------- | ---------- | ------ | --------------- | -------------------------------------- |
| `plate_worklist.completed` |            | stable | webhook, stream | A liquid handler worklist is completed |
| `plate_worklist.created`   |            | stable | webhook, stream | A liquid handler worklist is made      |

## `plugin_store.*`

| Event                  | Wire alias | Status | Delivered to              | What happened                      |
| ---------------------- | ---------- | ------ | ------------------------- | ---------------------------------- |
| `plugin_store.deleted` |            | stable | webhook, stream, pipeline | A plugin’s stored value is removed |
| `plugin_store.set`     |            | stable | webhook, stream, pipeline | A plugin’s stored value is set     |

## `project.*`

| Event                            | Wire alias | Status | Delivered to              | What happened                  |
| -------------------------------- | ---------- | ------ | ------------------------- | ------------------------------ |
| `project.access.granted`         |            | stable | webhook, stream, pipeline | Project access granted         |
| `project.access.request_decided` |            | stable | webhook, stream, pipeline | Project access request decided |
| `project.access.requested`       |            | stable | webhook, stream, pipeline | Project access requested       |
| `project.access.revoked`         |            | stable | webhook, stream, pipeline | Project access revoked         |
| `project.access.updated`         |            | stable | webhook, stream, pipeline | Project access updated         |
| `project.archived`               |            | stable | webhook, stream, pipeline | A project is archived          |
| `project.created`                |            | stable | webhook, stream, pipeline | A project is created           |
| `project.deleted`                |            | stable | webhook, stream, pipeline | A project is deleted           |
| `project.restored`               |            | stable | webhook, stream, pipeline | A project is restored          |
| `project.updated`                |            | stable | webhook, stream, pipeline | A project is edited            |

## `protocol.*`

| Event                        | Wire alias | Status | Delivered to              | What happened              |
| ---------------------------- | ---------- | ------ | ------------------------- | -------------------------- |
| `protocol.acknowledged`      |            | stable | webhook, stream, pipeline | Protocol acknowledged      |
| `protocol.deviation.updated` |            | stable | webhook, stream, pipeline | Protocol deviation updated |
| `protocol.imported`          |            | stable | webhook, stream, pipeline | A protocol is imported     |
| `protocol.training.assigned` |            | stable | webhook, stream, pipeline | Protocol training assigned |
| `protocol.training.removed`  |            | stable | webhook, stream, pipeline | Protocol training removed  |
| `protocol.version.created`   |            | stable | webhook, stream, pipeline | Protocol version created   |
| `protocol.version.updated`   |            | stable | webhook, stream, pipeline | Protocol version updated   |

## `publication.*`

| Event                   | Wire alias | Status | Delivered to    | What happened                    |
| ----------------------- | ---------- | ------ | --------------- | -------------------------------- |
| `publication.created`   |            | stable | webhook, stream | Someone asks to publish          |
| `publication.drafted`   |            | stable | webhook, stream | A repository draft is ready      |
| `publication.failed`    |            | stable | webhook, stream | Publishing gives up              |
| `publication.published` |            | stable | webhook, stream | A record is published with a DOI |

## `publication_target.*`

| Event                        | Wire alias | Status | Delivered to    | What happened                   |
| ---------------------------- | ---------- | ------ | --------------- | ------------------------------- |
| `publication_target.updated` |            | stable | webhook, stream | A publishing repository changes |

## `qc.*`

| Event                | Wire alias | Status | Delivered to              | What happened                               |
| -------------------- | ---------- | ------ | ------------------------- | ------------------------------------------- |
| `qc.back_in_control` |            | stable | webhook, stream, pipeline | A quality control series is back in control |
| `qc.violation`       |            | stable | webhook, stream, pipeline | A quality control point breaks a rule       |

## `reagent.*`

| Event                     | Wire alias | Status | Delivered to    | What happened                  |
| ------------------------- | ---------- | ------ | --------------- | ------------------------------ |
| `reagent.order.cancelled` |            | stable | webhook, stream | A reagent order is cancelled   |
| `reagent.order.placed`    |            | stable | webhook, stream | A reagent order is placed      |
| `reagent.order.received`  |            | stable | webhook, stream | A reagent order arrives        |
| `reagent.order.requested` |            | stable | webhook, stream | A reagent reorder is requested |

## `record.*`

| Event                   | Wire alias        | Status      | Delivered to              | What happened           |
| ----------------------- | ----------------- | ----------- | ------------------------- | ----------------------- |
| `record.alias.added`    |                   | stable      | webhook, stream, pipeline | Record alias added      |
| `record.alias.removed`  |                   | stable      | webhook, stream, pipeline | Record alias removed    |
| `record.amended`        |                   | provisional | stream                    | Record amended          |
| `record.archived`       |                   | stable      | webhook, stream, pipeline | A record is archived    |
| `record.assigned`       |                   | stable      | webhook, stream, pipeline | A record is assigned    |
| `record.created`        |                   | stable      | webhook, stream, pipeline | A record is created     |
| `record.deleted`        |                   | stable      | webhook, stream, pipeline | A record is deleted     |
| `record.moved`          |                   | stable      | webhook, stream, pipeline | A record is moved       |
| `record.restored`       |                   | stable      | webhook, stream, pipeline | A record is restored    |
| `record.signed`         | `notebook.signed` | stable      | webhook, stream, pipeline | A record is signed      |
| `record.status_changed` |                   | stable      | webhook, stream, pipeline | A record changes status |
| `record.updated`        |                   | stable      | webhook, stream, pipeline | A record is edited      |

## `record_workflow.*`

| Event                     | Wire alias | Status | Delivered to              | What happened                |
| ------------------------- | ---------- | ------ | ------------------------- | ---------------------------- |
| `record_workflow.updated` |            | stable | webhook, stream, pipeline | A record workflow is changed |

## `recurring.*`

| Event               | Wire alias | Status | Delivered to              | What happened                                |
| ------------------- | ---------- | ------ | ------------------------- | -------------------------------------------- |
| `recurring.updated` |            | stable | webhook, stream, pipeline | A repeating booking or experiment is changed |

## `registry.*`

| Event                    | Wire alias | Status | Delivered to              | What happened             |
| ------------------------ | ---------- | ------ | ------------------------- | ------------------------- |
| `registry.entry.created` |            | stable | webhook, stream, pipeline | A registry entry is added |

## `report.*`

| Event                     | Wire alias | Status | Delivered to              | What happened                 |
| ------------------------- | ---------- | ------ | ------------------------- | ----------------------------- |
| `report.created`          |            | stable | webhook, stream, pipeline | A report is started           |
| `report.generated`        |            | stable | webhook, stream, pipeline | A report is generated         |
| `report.schedule.created` |            | stable | webhook, stream           | A report is scheduled         |
| `report.schedule.deleted` |            | stable | webhook, stream           | A scheduled report is deleted |
| `report.schedule.updated` |            | stable | webhook, stream           | A scheduled report is changed |
| `report.updated`          |            | stable | webhook, stream, pipeline | A report is changed           |

## `request.*`

| Event               | Wire alias | Status | Delivered to              | What happened        |
| ------------------- | ---------- | ------ | ------------------------- | -------------------- |
| `request.decided`   |            | stable | webhook, stream, pipeline | A request is decided |
| `request.submitted` |            | stable | webhook, stream, pipeline | A request is sent    |

## `resource.*`

| Event              | Wire alias | Status | Delivered to              | What happened                             |
| ------------------ | ---------- | ------ | ------------------------- | ----------------------------------------- |
| `resource.created` |            | stable | webhook, stream, pipeline | Something bookable is added               |
| `resource.updated` |            | stable | webhook, stream, pipeline | Something bookable is changed or archived |

## `retention.*`

| Event               | Wire alias | Status | Delivered to    | What happened        |
| ------------------- | ---------- | ------ | --------------- | -------------------- |
| `retention.applied` |            | stable | webhook, stream | Retention is applied |

## `review.*`

| Event            | Wire alias | Status | Delivered to              | What happened       |
| ---------------- | ---------- | ------ | ------------------------- | ------------------- |
| `review.decided` |            | stable | webhook, stream, pipeline | A review is decided |

## `sample.*`

| Event                          | Wire alias | Status | Delivered to              | What happened                            |
| ------------------------------ | ---------- | ------ | ------------------------- | ---------------------------------------- |
| `sample.archived`              |            | stable | webhook, stream, pipeline | A sample is archived                     |
| `sample.consumed`              |            | stable | webhook, stream, pipeline | A sample is used                         |
| `sample.disposed`              |            | stable | webhook, stream, pipeline | A sample is disposed of                  |
| `sample.edited`                |            | stable | webhook, stream, pipeline | A sample is edited                       |
| `sample.hold_exceeded`         |            | stable | webhook, stream, pipeline | A sample is held too long                |
| `sample.label_printed`         |            | stable | webhook, stream, pipeline | A label is printed for a sample          |
| `sample.moved`                 |            | stable | webhook, stream, pipeline | A sample is moved                        |
| `sample.quarantined`           |            | stable | webhook, stream, pipeline | A sample is quarantined                  |
| `sample.received`              |            | stable | webhook, stream, pipeline | A sample is received                     |
| `sample.released`              |            | stable | webhook, stream, pipeline | A sample is released                     |
| `sample.reservation_cancelled` |            | stable | webhook, stream, pipeline | A reservation is cancelled               |
| `sample.reserved`              |            | stable | webhook, stream, pipeline | Part of a sample is reserved             |
| `sample.restored`              |            | stable | webhook, stream, pipeline | A sample is restored                     |
| `sample.workflow.advanced`     |            | stable | webhook, stream           | A sample moves to the next workflow step |
| `sample.workflow.enrolled`     |            | stable | webhook, stream           | A sample enters a workflow               |
| `sample.workflow.left`         |            | stable | webhook, stream           | A sample leaves a workflow               |

## `schedule.*`

| Event                | Wire alias | Status | Delivered to              | What happened                            |
| -------------------- | ---------- | ------ | ------------------------- | ---------------------------------------- |
| `schedule.accepted`  |            | stable | webhook, stream, pipeline | A proposed schedule is accepted          |
| `schedule.dismissed` |            | stable | webhook, stream, pipeline | A proposed schedule is dismissed         |
| `schedule.proposed`  |            | stable | webhook, stream, pipeline | A schedule is proposed for an experiment |

## `sheet.*`

| Event                                | Wire alias                   | Status | Delivered to              | What happened                         |
| ------------------------------------ | ---------------------------- | ------ | ------------------------- | ------------------------------------- |
| `sheet.archived`                     | `sheet_instance.archived`    | stable | webhook, stream, pipeline | A Sheet is archived                   |
| `sheet.created`                      | `sheet_instance.created`     | stable | webhook, stream, pipeline | A Sheet is created                    |
| `sheet.definition.created`           | `sheet_definition.created`   | stable | webhook, stream, pipeline | A Sheet definition is created         |
| `sheet.definition.updated`           | `sheet_definition.updated`   | stable | webhook, stream, pipeline | A Sheet definition is edited          |
| `sheet.definition.version.published` |                              | stable | webhook, stream, pipeline | Sheet definition version published    |
| `sheet.definition.version.retired`   |                              | stable | webhook, stream, pipeline | Sheet definition version retired      |
| `sheet.definition.versioned`         | `sheet_definition.versioned` | stable | webhook, stream, pipeline | A Sheet definition gets a new version |
| `sheet.restored`                     | `sheet_instance.restored`    | stable | webhook, stream, pipeline | A Sheet is restored                   |
| `sheet.updated`                      | `sheet_instance.updated`     | stable | webhook, stream, pipeline | A Sheet is edited                     |

## `shipment.*`

| Event                 | Wire alias | Status | Delivered to    | What happened            |
| --------------------- | ---------- | ------ | --------------- | ------------------------ |
| `shipment.cancelled`  |            | stable | webhook, stream | A shipment is cancelled  |
| `shipment.in_transit` |            | stable | webhook, stream | A shipment is on its way |
| `shipment.received`   |            | stable | webhook, stream | A shipment arrives       |
| `shipment.sent`       |            | stable | webhook, stream | A shipment is sent       |

## `signature.*`

| Event                        | Wire alias | Status | Delivered to    | What happened                    |
| ---------------------------- | ---------- | ------ | --------------- | -------------------------------- |
| `signature.timestamp_failed` |            | stable | webhook, stream | A signature’s timestamp gives up |
| `signature.timestamped`      |            | stable | webhook, stream | A signature is timestamped       |

## `sql_login.*`

| Event               | Wire alias | Status | Delivered to              | What happened          |
| ------------------- | ---------- | ------ | ------------------------- | ---------------------- |
| `sql_login.created` |            | stable | webhook, stream, pipeline | A SQL login is made    |
| `sql_login.revoked` |            | stable | webhook, stream, pipeline | A SQL login is revoked |

## `step.*`

| Event               | Wire alias | Status | Delivered to              | What happened                        |
| ------------------- | ---------- | ------ | ------------------------- | ------------------------------------ |
| `step.completed`    |            | stable | webhook, stream, pipeline | A protocol step is finished          |
| `step.reopened`     |            | stable | webhook, stream, pipeline | A protocol step is reopened          |
| `step.result_added` |            | stable | webhook, stream, pipeline | A result is added to a protocol step |

## `stocktake.*`

| Event                 | Wire alias | Status | Delivered to    | What happened           |
| --------------------- | ---------- | ------ | --------------- | ----------------------- |
| `stocktake.completed` |            | stable | webhook, stream | A stocktake is finished |

## `storage.*`

| Event                          | Wire alias | Status | Delivered to              | What happened                       |
| ------------------------------ | ---------- | ------ | ------------------------- | ----------------------------------- |
| `storage.alarm.cleared`        |            | stable | webhook, stream, pipeline | A freezer or room is back in range  |
| `storage.alarm.raised`         |            | stable | webhook, stream, pipeline | A freezer or room goes out of range |
| `storage.box.created`          |            | stable | webhook, stream, pipeline | A box is added                      |
| `storage.moved`                |            | stable | webhook, stream, pipeline | A sample is moved in storage        |
| `storage.placed`               |            | stable | webhook, stream, pipeline | A sample is placed in storage       |
| `storage.position.missing`     |            | stable | webhook, stream, pipeline | A box position is marked missing    |
| `storage.position.quarantined` |            | stable | webhook, stream, pipeline | A box position is blocked           |
| `storage.rack.created`         |            | stable | webhook, stream, pipeline | A rack is added                     |
| `storage.removed`              |            | stable | webhook, stream, pipeline | A sample is taken out of storage    |
| `storage.room.created`         |            | stable | webhook, stream, pipeline | A storage room is added             |
| `storage.shelf.created`        |            | stable | webhook, stream, pipeline | A shelf is added                    |
| `storage.site.created`         |            | stable | webhook, stream, pipeline | A storage site is added             |
| `storage.unit.created`         |            | stable | webhook, stream, pipeline | A freezer or storage unit is added  |

## `storage_unit_type.*`

| Event                       | Wire alias | Status | Delivered to              | What happened                  |
| --------------------------- | ---------- | ------ | ------------------------- | ------------------------------ |
| `storage_unit_type.created` |            | stable | webhook, stream, pipeline | A storage unit type is added   |
| `storage_unit_type.deleted` |            | stable | webhook, stream, pipeline | A storage unit type is deleted |
| `storage_unit_type.updated` |            | stable | webhook, stream, pipeline | A storage unit type is renamed |

## `study.*`

| Event                          | Wire alias | Status | Delivered to              | What happened                    |
| ------------------------------ | ---------- | ------ | ------------------------- | -------------------------------- |
| `study.deliverable.created`    |            | stable | webhook, stream, pipeline | A deliverable is added to a task |
| `study.deliverable.deleted`    |            | stable | webhook, stream, pipeline | A deliverable is removed         |
| `study.deliverable.updated`    |            | stable | webhook, stream, pipeline | A deliverable is changed         |
| `study.plan.snapshotted`       |            | stable | webhook, stream, pipeline | A study plan is snapshotted      |
| `study.task.created`           |            | stable | webhook, stream, pipeline | A planner task is added          |
| `study.task.deleted`           |            | stable | webhook, stream, pipeline | A planner task is removed        |
| `study.task.owner_changed`     |            | stable | webhook, stream, pipeline | Study task owner changed         |
| `study.task.resource_booked`   |            | stable | webhook, stream, pipeline | Study task resource booked       |
| `study.task.resource_released` |            | stable | webhook, stream, pipeline | Study task resource released     |
| `study.task.updated`           |            | stable | webhook, stream, pipeline | A planner task is changed        |
| `study.workstream.created`     |            | stable | webhook, stream, pipeline | A planner workstream is added    |
| `study.workstream.deleted`     |            | stable | webhook, stream, pipeline | A planner workstream is removed  |
| `study.workstream.updated`     |            | stable | webhook, stream, pipeline | A planner workstream is changed  |

## `term.*`

| Event          | Wire alias | Status | Delivered to              | What happened                          |
| -------------- | ---------- | ------ | ------------------------- | -------------------------------------- |
| `term.added`   |            | stable | webhook, stream, pipeline | A term is added to a shared list       |
| `term.updated` |            | stable | webhook, stream, pipeline | A term is changed, retired or restored |

## `term_list.*`

| Event               | Wire alias | Status | Delivered to              | What happened                                       |
| ------------------- | ---------- | ------ | ------------------------- | --------------------------------------------------- |
| `term_list.created` |            | stable | webhook, stream, pipeline | A shared term list is added                         |
| `term_list.updated` |            | stable | webhook, stream, pipeline | A shared term list is changed, archived or restored |

## `unit.*`

| Event          | Wire alias | Status | Delivered to              | What happened     |
| -------------- | ---------- | ------ | ------------------------- | ----------------- |
| `unit.created` |            | stable | webhook, stream, pipeline | A unit is added   |
| `unit.deleted` |            | stable | webhook, stream, pipeline | A unit is deleted |
| `unit.updated` |            | stable | webhook, stream, pipeline | A unit is changed |

## `validation.*`

| Event                      | Wire alias | Status | Delivered to    | What happened            |
| -------------------------- | ---------- | ------ | --------------- | ------------------------ |
| `validation.run_completed` |            | stable | webhook, stream | Validation checks finish |

## `watcher.*`

| Event                     | Wire alias | Status | Delivered to              | What happened                 |
| ------------------------- | ---------- | ------ | ------------------------- | ----------------------------- |
| `watcher.finding.created` |            | stable | webhook, stream, pipeline | A lab watcher finds something |

## `workspace.*`

| Event                               | Wire alias | Status      | Delivered to              | What happened                     |
| ----------------------------------- | ---------- | ----------- | ------------------------- | --------------------------------- |
| `workspace.backup.failed`           |            | stable      | webhook, stream, pipeline | A backup fails                    |
| `workspace.backup.overdue`          |            | stable      | webhook, stream, pipeline | Backups are overdue               |
| `workspace.backup.settings_changed` |            | stable      | webhook, stream           | The backup schedule changes       |
| `workspace.backup.succeeded`        |            | stable      | webhook, stream, pipeline | A backup finishes                 |
| `workspace.backup.target_changed`   |            | stable      | webhook, stream           | Where backups go changes          |
| `workspace.credential.created`      |            | provisional | stream                    | Workspace credential created      |
| `workspace.credential.revoked`      |            | provisional | stream                    | Workspace credential revoked      |
| `workspace.group_role.adopted`      |            | stable      | webhook, stream           | Workspace group role adopted      |
| `workspace.group_role.mapped`       |            | stable      | webhook, stream           | Workspace group role mapped       |
| `workspace.group_role.removed`      |            | stable      | webhook, stream           | Workspace group role removed      |
| `workspace.group.created`           |            | stable      | webhook, stream, pipeline | Workspace group created           |
| `workspace.group.deleted`           |            | stable      | webhook, stream, pipeline | Workspace group deleted           |
| `workspace.group.member_added`      |            | stable      | webhook, stream, pipeline | Workspace group member added      |
| `workspace.group.member_removed`    |            | stable      | webhook, stream, pipeline | Workspace group member removed    |
| `workspace.group.renamed`           |            | stable      | webhook, stream, pipeline | A group is renamed                |
| `workspace.invitation.created`      |            | stable      | webhook, stream, pipeline | Workspace invitation created      |
| `workspace.invitation.deleted`      |            | stable      | webhook, stream, pipeline | Workspace invitation deleted      |
| `workspace.invitation.updated`      |            | stable      | webhook, stream, pipeline | Workspace invitation updated      |
| `workspace.join_domains.changed`    |            | stable      | webhook, stream, pipeline | Join domains change               |
| `workspace.project_choices.changed` |            | stable      | webhook, stream, pipeline | Project choices change            |
| `workspace.regulated_lab.changed`   |            | stable      | webhook, stream, pipeline | Regulated-lab rules are switched  |
| `workspace.renamed`                 |            | stable      | webhook, stream, pipeline | Workspace renamed                 |
| `workspace.scim_group.created`      |            | stable      | webhook, stream           | Workspace scim group created      |
| `workspace.scim_group.deleted`      |            | stable      | webhook, stream           | Workspace scim group deleted      |
| `workspace.scim_group.updated`      |            | stable      | webhook, stream           | Workspace scim group updated      |
| `workspace.scim_token.created`      |            | stable      | webhook, stream           | Workspace scim token created      |
| `workspace.scim_token.revoked`      |            | stable      | webhook, stream           | Workspace scim token revoked      |
| `workspace.settings_access.changed` |            | stable      | webhook, stream           | Workspace settings access changed |
| `workspace.settings.created`        |            | stable      | webhook, stream, pipeline | Workspace settings created        |
| `workspace.settings.updated`        |            | stable      | webhook, stream, pipeline | Workspace settings updated        |
| `workspace.setup.completed`         |            | stable      | webhook, stream, pipeline | The workspace is set up           |
| `workspace.timestamping.updated`    |            | stable      | webhook, stream           | The time-stamping service changes |
