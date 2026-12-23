# Event Catalogue

The stable domain events Sheetbase emits — what they are called, what
produces them, what the payload looks like, and which consumers can see
them. Read this instead of inferring meaning from database table changes:
internal `change_events` entity/operation pairs are an implementation
detail and may change; the names here will not.

Every event, by name, is in [the event reference](event-reference.md), which is
generated from the catalogue and checked in CI so it cannot fall behind. This
page explains how to read them.

Pinned in code by `src/lib/event-catalogue.ts` (`EVENT_CATALOGUE`), which
drift tests hold equal to the webhook delivery map. `change_events` stays
the single durable source; events are lightweight notifications, not a
second audit/evidence store.

## Envelope

Every catalogue event shares one envelope:

| Field           | Meaning                                                                    |
| --------------- | -------------------------------------------------------------------------- |
| `event`         | Canonical stable name (e.g. `sheet.updated`).                              |
| `schemaVersion` | Envelope schema version, currently `'1'`.                                  |
| `id`            | Globally unique event id (the `change_events` id). Use as idempotency key. |
| `occurredAt`    | Creation timestamp (ISO 8601).                                             |
| `workspaceId`   | Owning workspace.                                                          |
| `actor`         | `{ userId, credentialId, clientId }` — exactly one of user/credential set. |
| `provenance`    | `{ entityType, operation, entityUuid, sequence, recordId, projectId }`.    |
| `data`          | Lightweight summary — never the source of truth. Re-read the object.       |

Order within a workspace with `provenance.sequence` (gapless, monotonic).
Deduplicate across retries/replays with `id`.

## Versioning

- Event names are added, never renamed (`docs/development/conventions.md`).
- `schemaVersion` is `'1'` with no negotiation in this revision; a future
  version will be additive (new optional fields) with the old form still
  accepted.
- Shipped wire names that leak table names stay on the wire as documented
  aliases (below). New subscribers should use the canonical names;
  subscription filters accept either form. Aliases are retired only with an
  explicit migration, never silently.

## Families

Status `stable` = safe for external consumers today. Status `provisional` =
pinned name + producer, visible over SSE, not webhook-surfaced yet
(EVENT-03 decides surfacing). Status `reserved` = never emitted; the name is
claimed so it cannot be reused.

### Record (`stable`)

| Event                                                                                                           | Produced by                                                                                                           |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `record.created` / `record.updated` / `record.moved` / `record.deleted` / `record.archived` / `record.restored` | `record` + `create` / `update` / `move` / `delete` / `archive` / `restore`                                            |
| `record.amended` (`provisional`)                                                                                | `record` + `amend` (via `api.create_amendment`)                                                                       |
| `record.status_changed`                                                                                         | `record` + `update` with effect `status_changed`, instead of `record.updated` ([moving records](record-moves-api.md)) |

### Dataset / Version (`stable`)

| Event                                                                           | Produced by                                                                                                                      |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `dataset.created` / `dataset.updated` / `dataset.archived` / `dataset.restored` | `dataset` + `create` / `update` / `archive` / `restore`                                                                          |
| `dataset.versioned`                                                             | `dataset_version` + `create`. Carries the parent `datasetId`. Consumed by pipeline event schedules (with `datasetId` filtering). |

### Sheet (`stable`, canonical names with wire aliases)

| Canonical event                                                         | Wire alias (still emitted)   | Produced by                                                    |
| ----------------------------------------------------------------------- | ---------------------------- | -------------------------------------------------------------- |
| `sheet.created` / `sheet.updated` / `sheet.archived` / `sheet.restored` | `sheet_instance.*`           | `sheet_instance` + `create` / `update` / `archive` / `restore` |
| `sheet.definition.created` / `sheet.definition.updated`                 | `sheet_definition.*`         | `sheet_definition` + `create` / `update`                       |
| `sheet.definition.versioned`                                            | `sheet_definition.versioned` | `sheet_definition_version` + `create`                          |

A Sheet Definition is the reusable versioned configuration; a Sheet is the
instantiated working object. Instances stay bound to the definition version
they were created from.

### Notebook / Review (`stable`, one reserved, template aliases)

| Canonical event                                           | Wire alias                    | Produced by                                                                    |
| --------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------ |
| `notebook.submitted`                                      | —                             | `review_submission` + `create`                                                 |
| `notebook.amended` (`reserved`, never emitted)            | `notebook.amended`            | none — the submission trigger is INSERT-only; amendments emit `record.amended` |
| `review.decided`                                          | —                             | `review_decision` + `create` (request-changes / reject / approve / withdraw)   |
| `record.signed`                                           | `notebook.signed`             | `signature` + `create`                                                         |
| `notebook.template.created` / `notebook.template.updated` | `notebook_template.*`         | `notebook_template` + `create` / `update`                                      |
| `notebook.template.versioned`                             | `notebook_template.versioned` | `notebook_template_version` + `create`                                         |

"Notebook" is the block document owned by a record (experiment, protocol
template, report) — not a separate table.

`record.signed` is the canonical name for a signature on a record. The wire
still says `notebook.signed`, so existing receivers keep working, and a
subscription may list either name (they match each other).

### Samples, bookings, imports, approvals, storage and instruments (`stable`, webhook and SSE)

Several events share one `change_events` pair, so the payload picks between
them (`when` in the catalogue).

| Event                                                                                                                                          | Produced by                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sample.received` / `sample.moved` / `sample.consumed` / `sample.released` / `sample.quarantined` / `sample.disposed` / `sample.hold_exceeded` | `sample_event` + `create`, by the event's `operation` (receive, transfer, consume, release, ...)                                                                                       |
| `sample.edited` / `sample.archived` / `sample.restored`                                                                                        | `sample_event` + `create`, by the event's `operation` (edit, archive, restore)                                                                                                         | `operation`, `recordId`                                                                         |
| `sample.label_printed`                                                                                                                         | `sample_event` + `create`, when the event's `operation` is `print`                                                                                                                     |
| `storage.position.quarantined` / `storage.position.missing`                                                                                    | `storage_position` + `update`, by the position's `status`                                                                                                                              |
| `sample.reserved` / `sample.reservation_cancelled`                                                                                             | `sample_reservation` + `create`, or `update` once its `state` is `cancelled`                                                                                                           | `reservationId`, `sampleRecordId`, `experimentRecordId`, `quantity`, `unit`, `planned`, `state` |
| `storage.site.created` / `.room.created` / `.unit.created` / `.shelf.created` / `.rack.created` / `.box.created`                               | `storage_site`, `storage_room`, `storage_unit`, `storage_shelf`, `storage_rack` or `storage_box` + `create`                                                                            | the new location's columns                                                                      |
| `booking.created`                                                                                                                              | `calendar_booking` + `create`                                                                                                                                                          |
| `booking.updated` / `booking.cancelled`                                                                                                        | `calendar_booking` + `update`, by `status` (`cancelled` or not)                                                                                                                        |
| `import.created`                                                                                                                               | `dataset_import` + `create`                                                                                                                                                            |
| `import.committed` / `import.failed`                                                                                                           | `dataset_import` + `update`, by `status`                                                                                                                                               |
| `approval.requested`                                                                                                                           | `approval_request` + `create`                                                                                                                                                          |
| `approval.approved` / `approval.returned` / `approval.withdrawn`                                                                               | `approval_request` + `update`, by the new `state`                                                                                                                                      |
| `storage.placed` / `storage.moved` / `storage.removed`                                                                                         | `storage_movement` + `create`, by the movement's `operation` (`place`, `move`, `remove`)                                                                                               |
| `storage.alarm.raised` / `storage.alarm.cleared`                                                                                               | `storage_alarm` + `create` / `resolve`; the payload names the `feed`, its `state` (`low`, `high` or `ok`), `value`, `lowLimit`, `highLimit` and the `storageUnitId` or `storageRoomId` |
| `instrument.run.created`                                                                                                                       | `instrument_run` + `create`                                                                                                                                                            |
| `instrument.run.completed` / `instrument.run.failed`                                                                                           | `instrument_run` + `update`, by `status`                                                                                                                                               |

Approval events are generic: `data.object_kind` says what was approved. A request to publish a pipeline version has `object_kind` `pipeline_definition_version` and `object_id` the version; once it is approved the version is published and `pipeline.version.published` follows.

### Lab features: stock, shipping, requests, holds, workflows (`stable`, webhook and SSE)

Added with migration 0099. Every event below is delivered to webhooks and the
live feed, carries the standard envelope, and has the payload keys listed
(`data` in the envelope). The event is picked by the payload key shown, as with
the sample events above. Subscribe with these names; `api.create_webhook_subscription`
accepts them.

| Event                                                                                      | Produced by                                                                                                          | Payload highlights                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reagent.order.requested` / `.placed` / `.received` / `.cancelled`                         | `material` + `update`, by `action` (`reorder-requested`, `reorder-ordered`, `reorder-received`, `reorder-cancelled`) | `orderId`; `quantity`, `unit` (requested); `reference` (placed); `lot`, `newRecordId` (received). `recordId` is the material record.                                                                                                                                   |
| `stocktake.completed`                                                                      | `stocktake` + `update`, when `status` is `completed`                                                                 | `stocktakeId`, `number`, `scopeLevel`, `scopeName`, `scopePath`, `counts` (items by state), `completedByUserId`                                                                                                                                                        |
| `shipment.sent` / `shipment.in_transit` / `shipment.received` / `shipment.cancelled`       | `shipment` + `update`, by `event`                                                                                    | `shipmentId`, `reference` (`SHP-0001`), `direction`, `counterparty`, `status`, `carrier`, `trackingReference`, `expectedOn`, `items`. An outbound shipment going into transit is `shipment.sent`; an inbound one is `shipment.in_transit`.                             |
| `request.submitted`                                                                        | `request` + `create`                                                                                                 | `recordId`, `identifier`, `title`, `model`, `status`, `requestedByUserId`                                                                                                                                                                                              |
| `request.decided`                                                                          | `request` + `update`                                                                                                 | as above plus `decision` (`accepted`, `declined` or `completed`) and `decidedByUserId`                                                                                                                                                                                 |
| `legal_hold.created` / `legal_hold.released`                                               | `workspace_settings` + `create` / `update`, by `effect` (`legal_hold`, `legal_hold_released`)                        | `holdId`, `name`; `projectId` is the held project, if any                                                                                                                                                                                                              |
| `retention.applied`                                                                        | `workspace_settings` + `update`, when `effect` is `retention_applied`                                                | `kind` (null for every kind), `archived` (how many). Sent once per run, and only when something was archived. Each archived record also emits `record.archived`.                                                                                                       |
| `sample.workflow.enrolled` / `.advanced` / `.left`                                         | `sample_workflow_run` + `update`, by `change`                                                                        | `runId`, `recordId`, `workflowId`, `workflow`, `fromStage`, `toStage`, `completed`                                                                                                                                                                                     |
| `incident.reported`                                                                        | `incident` + `create`                                                                                                | `recordId`, `identifier`, `title`, `model`, `status`. Any record of a model with the Incident log box ticked; it also emits `record.created`.                                                                                                                          |
| `registry.entry.created`                                                                   | `registry_entry` + `create`                                                                                          | `recordId`, `identifier`, `title`, `registry` (the model key). Any record of a registry model; it also emits `record.created`.                                                                                                                                         |
| `protocol.imported`                                                                        | `protocol_import` + `create`                                                                                         | `recordId`, `identifier`, `title`, `provider`, `url`, `steps`. A protocol written elsewhere (for example on protocols.io) imported as a draft protocol; it also emits `record.created`.                                                                                |
| `instrument.reading.out_of_limits` / `instrument.reading.back_in_range`                    | `instrument_feed` + `update`, by `limitState` (not `ok` / `ok`)                                                      | `feedId`, `feed`, `instrumentId`, `instrument`, `limitState` (`low`, `high` or `ok`), `previousState`, `value`, `unit`, `lowLimit`, `highLimit`, `readingAt`. Sent when a feed crosses a limit, not on every reading.                                                  |
| `record.assigned`                                                                          | `record_assignment` + `update`                                                                                       | `recordId`, `identifier`, `title`, `assigneeUserId` (null when unassigned), `previousAssigneeUserId`                                                                                                                                                                   |
| `step.completed` / `step.reopened`                                                         | `step_completion` + `create` / `delete`                                                                              | `blockId`, `recordId`, `identifier`, `title`, `stepNumber`, `step`, `completedByUserId`                                                                                                                                                                                |
| `experiment.part_created`                                                                  | `experiment_part` + `create`                                                                                         | `partId`, `partNumber`, `part`, `recordId`, `identifier`, `title`, `dayOffset`, `assigneeUserId`                                                                                                                                                                       |
| `experiment.part_opened`                                                                   | `part_opened` + `create`                                                                                             | As `experiment.part_created`. Sent when a part becomes the current one: the experiment starts, or the part before it is done.                                                                                                                                          |
| `experiment.part_completed` / `experiment.part_reopened`                                   | `part_completion` + `create` / `delete`                                                                              | As `experiment.part_created`, plus `completedByUserId`. A part is done when its steps are, or when it is marked done.                                                                                                                                                  |
| `experiment.part_signed`                                                                   | `part_signoff` + `create`                                                                                            | `signoffId`, `signedByUserId`, `signerName`, `digest` (SHA-256 of the part as it was signed), `authMethod`, plus the part fields of `experiment.part_created`. Signing freezes the part and opens the next.                                                            |
| `experiment.part_countersigned`                                                            | `part_countersign` + `create`                                                                                        | As `experiment.part_signed`, plus `countersignsId`, the signature it countersigns.                                                                                                                                                                                     |
| `experiment.part_amended`                                                                  | `part_amendment` + `create`                                                                                          | `amendmentId`, `signoffId` (the signature set aside), `reason`, `amendedByUserId`, plus the part fields. The old signature stays on record.                                                                                                                            |
| `step.result_added`                                                                        | `step_result` + `create`                                                                                             | `blockId` (the step), `resultBlockId`, `label`, `recordId`, `identifier`, `title`, `stepNumber`, `step`                                                                                                                                                                |
| `compound.lot_added`                                                                       | `compound_lot` + `create`                                                                                            | `recordId` (the lot), `identifier`, `compoundId`, `compound`, `title`, `kind`                                                                                                                                                                                          |
| `experiment.series_member_added` / `experiment.series_member_removed`                      | `experiment_series_member` + `create` / `delete`                                                                     | `seriesRecordId`, `seriesIdentifier`, `seriesTitle`, `memberRecordId`, `memberIdentifier`, `memberTitle`, `position`. The event belongs to the series record.                                                                                                          |
| `plate_run.created` / `plate_run.analysed` / `plate_run.archived`                          | `plate_run` + `create` / `update`, by `change` (`analysed`, `archived`)                                              | `plateRunId`, `reference`, `name`; `format` on create; `qcStatus`, `zPrime`, `hitSamples`, `testedSamples` on analysed.                                                                                                                                                |
| `plate_run.linked` / `plate_run.unlinked`                                                  | `plate_run` + `update`, by `change` (`linked`, `unlinked`)                                                           | `plateRunId`, `reference`, `name`, `recordId`, `previousRecordId`.                                                                                                                                                                                                     |
| `plate_run.measurements_published`                                                         | `plate_run` + `update`, by `change` (`measurements_published`)                                                       | `plateRunId`, `reference`, `name`, `recordId`, `published`, `skipped`.                                                                                                                                                                                                 |
| `plate_design.assay_setup_saved`                                                           | `plate_design` + `update`, by `change` (`assay_setup_saved`)                                                         | `plateDesignId`, `name`, `plateRunId`, `normalisation`, `curveModel`.                                                                                                                                                                                                  |
| `plate_worklist.created` / `plate_worklist.completed`                                      | `plate_worklist` + `create` / `update`, by `change` (`completed`)                                                    | `worklistId`, `reference`, `name`, `transfers`; `format` on create; `samplesWithdrawn` on completed.                                                                                                                                                                   |
| `instrument.run.converted`                                                                 | `instrument_run_document` + `create`                                                                                 | `runId`, `instrumentId`, `format`, `technique`, `vendor`, `converter`, `converterVersion`, `measurements`.                                                                                                                                                             |
| `qc.violation`                                                                             | `qc_violation` + `create`                                                                                            | `seriesId`, `name`, `pointId`, `value`, `z`, `rules`, `instrumentId`, `designId`, `plateRunId`, `at`.                                                                                                                                                                  |
| `qc.back_in_control`                                                                       | `qc_series` + `update`, by `change` (`back_in_control`)                                                              | `seriesId`, `name`, `pointId`, `value`, `z`, `instrumentId`, `designId`, `at`.                                                                                                                                                                                         |
| `instrument.job.queued` / `.staged` / `.started` / `.completed` / `.failed` / `.cancelled` | `instrument_job` + `create` / `update`, by `change`                                                                  | `jobId`, `reference` (`IJ-0007`), `instrumentId`, `instrument`, `worklistId`, `recordId`, `status`, `driver`; `error` on failed; `result` (`transfers`, `byStatus`, `withdrawals`) on completed. `staged` is the run waiting on the robot for a person to press Start. |
| `schedule.proposed` / `schedule.accepted` / `schedule.dismissed`                           | `schedule_proposal` + `create` / `update`, by `change`                                                               | `proposalId`, `reference` (`SP-0003`), `recordId`, `reason` (`plan` or `slip`), `status`, `items` (how many slots), `conflicts` (how many have something in the way).                                                                                                  |
| `code_cell.run` / `code_cell.reproduced`                                                   | `code_cell_run` + `create` / `update`, by `change`                                                                   | `runId`, `reference` (`CC-0004`), `recordId`, `blockId`, `language`, `status`, `runtime`; `matches` and `reproducesRunId` on reproduced.                                                                                                                               |
| `experiment.gate_opened`                                                                   | `gate_opening` + `create`                                                                                            | `gateId` (`block:<id>` or `part:<id>`), `gate`, `mode` (`warn` or `block`), `blockId`, `partId`, `partNumber`, `part`, `recordId`, `identifier`, `title`. Sent once when a gate becomes met, and again if it closes and opens later.                                   |
| `experiment.gate_overridden`                                                               | `gate_override` + `create`                                                                                           | As `experiment.gate_opened`, plus `reason`, `missing` (what was still to do, in words) and `userId`. Sent when someone goes on past a gate that warns.                                                                                                                 |

`request.submitted`, `request.decided`, `incident.reported`, `registry.entry.created`, `record.assigned`,
`step.completed`, `step.reopened`, `step.result_added`, `experiment.series_member_added`,
`experiment.series_member_removed`, `experiment.part_created`, `experiment.part_opened`,
`experiment.part_completed`, `experiment.part_reopened`, `experiment.gate_opened`,
`experiment.gate_overridden`, `experiment.part_signed`, `experiment.part_countersigned`,
`experiment.part_amended` and
`compound.lot_added`
are also pipeline trigger events (they sit in the `record` family, like `record.created`).

Booking rules, calendar feeds, step timers, solution preparation and display
settings are personal or configuration changes and are not events.

### Record types and their fields (`stable`, webhook, SSE and pipeline triggers)

| Event                     | Produced by                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------- |
| `model.created`           | `record_model` + `create`                                                             |
| `model.updated`           | `record_model` + `update`; `changes` lists each changed column as `{ from, to }`      |
| `model.field.created`     | `record_field_definition` + `create`                                                  |
| `model.field.updated`     | `record_field_definition` + `update` (`change` = `definition`); also retiring a field |
| `model.version.created`   | `record_model_version` + `create`                                                     |
| `model.version.published` | `record_model_version` + `update` (`effect` = `published`)                            |

Fields carry `kind` (the key of the record type), `fieldName`, `label`, `logicalType`
and `lifecycle`. Every way of changing a type fires them: the settings page, the API,
the assistant and plugins. Changing a field's spec limits is not part of these events.

### Choices, rules and published versions (`stable`, webhook, SSE and pipeline triggers)

| Event                                              | Produced by                                               |
| -------------------------------------------------- | --------------------------------------------------------- |
| `model.field.option.created` / `.updated`          | `model_field_option` + `create` / `update` (retiring too) |
| `model.rule.created` / `.updated` / `.removed`     | `model_rule` + `create` / `update` / `delete`             |
| `model.link_rule.set` / `.removed`                 | `model_relationship_rule` + `update` / `delete`           |
| `model.version.discarded`                          | `record_model_version` + `delete`                         |
| `sheet.definition.version.published` / `.retired`  | `sheet_definition_version` + `update` (`lifecycle`)       |
| `notebook.template.version.published` / `.retired` | `notebook_template_version` + `update` (`lifecycle`)      |

Rules carry `modelKey`, `name`, `effect` and `fieldKeys` (and `changes` on update);
link rules carry `sourceModelKey`, `linkType`, `targetModelKey`, `minLinks` and
`maxLinks`. See [models, sheets and templates](models-sheets-templates-api.md).

### Record aliases and label templates (`stable`, webhook, SSE and pipeline triggers)

| Event                                         | Produced by                            |
| --------------------------------------------- | -------------------------------------- |
| `record.alias.added` / `record.alias.removed` | `record_alias` + `create` / `delete`   |
| `label.template.created` / `.updated`         | `label_template` + `create` / `update` |

Aliases carry `recordId` and `alias`. Label templates carry `name`,
`recordKind`, `isDefault` and `archived` (and `changes` on update). See
[experiments, reviews and records](experiments-reviews-api.md).

### Orders, prices, rates and scheduled reports (`stable`, webhook and SSE)

| Event                                               | Produced by                                         |
| --------------------------------------------------- | --------------------------------------------------- |
| `order.priced` / `order.price_removed`              | `reagent_order_price` + `update` / `delete`         |
| `instrument.rate_set` / `instrument.rate_removed`   | `instrument_rate` + `update` / `delete`             |
| `report.schedule.created` / `.updated` / `.deleted` | `scheduled_report` + `create` / `update` / `delete` |

Price and rate events carry the order or instrument id and the currency, never
the amount: the amount is read with the calls in
[`spend-and-usage-api.md`](spend-and-usage-api.md), which needs the right to
see it. A schedule's own bookkeeping (next run, last result) does not emit.

### Trusted timestamps (`stable`, webhook and SSE)

| Event                            | Produced by                                                           | Payload highlights                                                             |
| -------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `signature.timestamped`          | `signature_timestamp` + `create`                                      | `signatureId`, `revisionId`, `authority`, `genTime`. `recordId` is the record. |
| `signature.timestamp_failed`     | `signature_timestamp` + `update`, when `action` is `timestamp-failed` | `signatureId`, `revisionId`, `error`. Sent once, after the sixth failed try.   |
| `workspace.timestamping.updated` | `signature_timestamp` + `update`, when `action` is `timestamping-set` | `enabled`, `authority` (`dfn`, `digicert`, `custom` or null)                   |

The token itself is on the `signature_timestamps` resource; see
[`trusted-timestamps-api.md`](trusted-timestamps-api.md).

### Open tables, ontology and publishing (`stable`, webhook and SSE)

| Event                        | Produced by                                                            | Payload highlights                                                       |
| ---------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `lake.table.updated`         | `lake_table` + `update`, when `action` is `lake-table-updated`         | `tableName`, `label`, `rowCount`, `snapshotId`                           |
| `lake.settings.updated`      | `lake_table` + `update`, when `action` is `lake-settings`              | `enabled`                                                                |
| `publication.created`        | `publication` + `create`                                               | `objectKind`, `objectId`. `recordId` is the experiment when there is one |
| `publication.drafted`        | `publication` + `update`, when `action` is `publication-drafted`       | `objectKind`, `objectId`, `doi` (reserved), `draftUrl`                   |
| `publication.published`      | `publication` + `update`, when `action` is `publication-published`     | `objectKind`, `objectId`, `doi`, `recordUrl`                             |
| `publication.failed`         | `publication` + `update`, when `action` is `publication-failed`        | `objectKind`, `objectId`, `error`. Sent once, after the fifth failed try |
| `publication_target.updated` | `publication_target` + `update`, when `action` is `target-saved`       | `kind`, `name`, `enabled`                                                |
| `ontology.term.linked`       | `ontology_annotation` + `create`                                       | `targetKind`, `targetId`, `iri`, `label`, `ontology`                     |
| `ontology.term.unlinked`     | `ontology_annotation` + `delete`                                       | `targetKind`, `targetId`, `iri`, `label`                                 |
| `ontology.settings.updated`  | `ontology_annotation` + `update`, when `action` is `ontology-settings` | `enabled`                                                                |

See [`open-tables-api.md`](open-tables-api.md) and
[`publishing-api.md`](publishing-api.md).

### Validation (`stable`, webhook and SSE)

| Event                      | Produced by                 | Payload highlights                                             |
| -------------------------- | --------------------------- | -------------------------------------------------------------- |
| `validation.run_completed` | `validation_run` + `create` | `runId`, `status`, `passed`, `failed`, `skipped`, `appVersion` |

The full results are on the `validation_runs` resource; see
[`validation-api.md`](validation-api.md).

### Data contracts (`stable`, webhook, SSE and pipeline triggers)

| Event                      | Produced by                          | Payload highlights                                                                               |
| -------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `contract.created`         | `data_contract` + `create`           | `contractId`, `name`, `version`, `lifecycle`                                                     |
| `contract.updated`         | `data_contract` + `update`           | `contractId`, `name`, `version`, `lifecycle`                                                     |
| `contract.deleted`         | `data_contract` + `delete`           | `contractId`, `name`                                                                             |
| `contract.check.completed` | `data_contract_run` + `create`       | `runId`, `contractId`, `status`, `trigger`, `datasetId`, `rowsChecked`, `failedRules`, `blocked` |
| `contract.breached`        | `data_contract_standing` + `update`  | `contractId`, `status`, `previousStatus`, `datasetId`, `runId`                                   |
| `contract.restored`        | `data_contract_standing` + `restore` | `contractId`, `status`, `previousStatus`, `datasetId`, `runId`                                   |

`contract.breached` fires once when a contract's standing gets worse and
`contract.restored` once when it passes again, not on every failing check. The
findings of each check are on the `data_contract_runs` resource; see
[`data-contracts-api.md`](data-contracts-api.md).

### Pipeline (`stable`, webhooks and pipeline triggers)

| Event                         | Produced from                                                   | Payload (the row)                                                                                |
| ----------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `pipeline.created`            | `pipeline_definition` + `create`                                | `id`, `key`, `name`, `description`, `lifecycle`                                                  |
| `pipeline.inbox_item.created` | `pipeline_inbox_item` + `create`                                | `id`, `userId`, `title`, `datasetId`, `datasetVersionId`, `dueAt`                                |
| `pipeline.updated`            | `pipeline_definition` + `update`                                | the same; `lifecycle` is `active` or `retired`; `start_rules` holds the rules                    |
| `pipeline.deleted`            | `pipeline_definition` + `delete`                                | the same                                                                                         |
| `pipeline.version.created`    | `pipeline_definition_version` + `create`                        | `id`, `definition_id`, `version`, `lifecycle`, `configuration`                                   |
| `pipeline.version.published`  | `pipeline_definition_version` + `update`, `lifecycle=published` | the same                                                                                         |
| `pipeline.version.retired`    | `pipeline_definition_version` + `update`, `lifecycle=retired`   | the same                                                                                         |
| `pipeline.version.updated`    | `pipeline_definition_version` + `update` (a draft changed)      | the same                                                                                         |
| `pipeline.run.created`        | `pipeline_run` + `create`                                       | `id`, `definition_version_id`, `trigger_kind`, `retry_of_run_id`, `parameters`, `input_versions` |
| `pipeline.run.succeeded`      | `pipeline_run` + `update`, `status=succeeded`                   | the run, with `result` (`rowCount`, output dataset and version)                                  |
| `pipeline.run.failed`         | `pipeline_run` + `update`, `status=failed`                      | the run, with `error_code` and `error_message`                                                   |
| `pipeline.run.cancelled`      | `pipeline_run` + `update`, `status=cancelled`                   | the run                                                                                          |
| `pipeline.run.waiting`        | `pipeline_run` + `update`, `status=waiting`                     | the run; the prompt is on `pipeline_run_prompts` and a person answers it in the app              |
| `pipeline.run.updated`        | `pipeline_run` + `update` (it resumed)                          | the run                                                                                          |
| `pipeline.schedule.created`   | `pipeline_schedule` + `create`                                  | `id`, `definition_id`, `kind`, `spec`, `enabled`                                                 |
| `pipeline.schedule.updated`   | `pipeline_schedule` + `update`                                  | the same; bookkeeping (next and last run times) sends nothing                                    |
| `pipeline.schedule.deleted`   | `pipeline_schedule` + `delete`                                  | the same                                                                                         |

`pipeline.run.completed` is sent by the pipeline engine itself when a run
finishes, to subscriptions that ask for it.
`pipeline.run.reproduced` (from `pipeline_reproduction`; stable, delivered to
webhooks, not a trigger),
`lineage.endpoint.created` / `lineage.endpoint.updated` / `lineage.delivery_failed`
(from `lineage_target`; the last two are stable and delivered to webhooks).

Every event above can start a pipeline. A run event never starts its own
pipeline again, directly or through other pipelines it started: the scheduler
follows the chain of runs back (each started by the run event before it) and
skips the event when this pipeline is in it. So "run B when A succeeds" works,
and so does A then B then C, but A then B then A does not loop. The triggerable
set is pinned in code by `PIPELINE_TRIGGER_EVENTS` (`src/lib/pipeline-schedule.ts`).

### Plugins (`stable`, webhooks and pipeline triggers)

`extension.installed` (`change=installed`), `extension.updated`
(`change=updated`: a new version was installed and comes back switched off;
payload carries `previousVersion`), `extension.enabled` and
`extension.disabled` (`change=enabled` / `disabled`) and `extension.removed`
(`change=removed`), all from `extension`. Payloads carry `extensionKey`,
`name`, `version` and `status`, never the manifest; the install is on the
`extensions` resource.

See [`pipelines.md`](../subsystems/pipelines.md) for the trigger model
(manual / schedule / event) and at-least-once cursor semantics.

### Administration (`stable` for projects, `provisional` for the rest, SSE only for provisional)

`project.created` / `project.updated` / `project.deleted` / `project.archived` /
`project.restored` (`stable`, webhook-surfaced and pipeline triggers),
`workspace.invitation.created` / `.updated` / `.deleted`,
`workspace.settings.created` / `.updated`,
`project.access.granted` / `.updated` / `.revoked`,
`workspace.credential.created` / `workspace.credential.revoked`
(rotation emits the pair so it is reconstructable; payloads carry display
metadata only, never secrets).

### Agent permissions, checks and watchers (`provisional`, SSE; `watcher.finding.created` also webhook and pipeline trigger)

`agent.policy.changed` (an admin changed what agents may do with an action),
`agent.action.requested` (an agent asked to take an action),
`agent.action.decided` (`event=decided`: a person approved or rejected it),
`agent.action.completed` (`event=completed`: it ran and succeeded or failed),
`extension.point.enabled` and `extension.point.disabled` (`change=point_enabled` or `point_disabled`: an administrator switched a part of a plugin on or off),
`extension.settings.changed` (`change=settings_changed`: an administrator changed a plugin’s time, memory or data limits, set its connection details (setting names only, never values), or asked for its packages to be installed again; payload carries `extensionKey`, `setting` (`limits`, `packages`, `connection` or `remote`) and, for limits, `overrides`; for `remote` it carries `allowPrivate` or `rotated: true`, never a key),
`extension.field_type.applied` and `extension.field_type.removed` (`change=field_type_applied` or `field_type_removed`: a model field was given a plugin’s field type, or lost it; payload carries `modelKey` and `fieldName`),
`extension.invoked` (`change=invoked`: a plugin ran something (an operation, analysis, calculator, check, search, import, export, preview, reaction or save hook, publisher or notification channel); payload carries `extensionKey` (the plugin’s name in the workspace), `point`, `itemId`, `ok` and `runner`),
`ai.eval.completed` (a Checks run finished, with how many passed) and
`watcher.finding.created` (a watcher found something; payload carries the
finding kind, title and record, and starts a pipeline set to that event).

### Folders, the audit check and SQL logins (`stable`, webhook and SSE)

| Event                                                  | Produced by                                                                                                           |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `folder.created` / `folder.updated` / `folder.deleted` | `folder` + `create` / `update` / `delete`. Pipeline triggers.                                                         |
| `folder.items_moved`                                   | `folder` + `move` (datasets, sheets, analysis views or pipelines filed). Pipeline trigger.                            |
| `audit.verified`                                       | `system` + `create`, from the nightly check or `run_audit_verification`; `ok` false when it failed. Pipeline trigger. |
| `sql_login.created` / `sql_login.revoked`              | `api_credential` + `create` / `revoke` with `kind` `sql_login`. Never carries the password.                           |

A record that changes project or folder produces `record.moved` (`record` +
`move`), with `fromProjectId` when it changed project.

### Agents on the Agents page, their policies, proposals and workflows (`stable`, webhook, SSE and pipeline trigger)

`agent.enabled` / `agent.disabled` (`event=enabled` or `disabled`: an agent was
switched on or off; payload carries `agentId`, `displayId`, `name` and
`enabled`), `agent.signed_policy.changed` (`effect=agent_policy_changed`: an
agent's policy was changed with a reason and a signature; payload carries
`displayId`, `revision`, `policy` and `reason`),
`agent.operation_policy.created` and `agent.operation_policy.disabled`
(`event=disabled`: a policy that lets a service credential run a kind of draft
on its own was made or turned off), `agent.proposal.created` /
`agent.proposal.updated` (an agent proposed a change, and it moved on; payload
carries `status` and `operationKind`) and `agent.workflow.created` /
`agent.workflow.updated` (a workflow started, or its `status` moved on; payload
carries `workflowId`, `goal`, `status`, `previousStatus`, `currentStep` and
`revision`). See [agent-permissions-api.md](agent-permissions-api.md).

### AI preferences (`stable`, webhook, SSE and pipeline trigger)

`ai.preference.saved` / `ai.preference.updated` / `ai.preference.deleted`
(`ai_preference` + `create` / `update` / `delete`: something the assistant
remembers about how the lab or one person likes things done was saved, changed
or removed; payload carries `preferenceId`, `scope` (`workspace` or `user`) and
`topic`, never the text). See [ai-preferences-api.md](ai-preferences-api.md).

### People and sign-in (`stable`, webhook and SSE)

`member.work_handed_over` (counts of what moved and what stayed, by kind of
work), `member.absence_set` (dates and the delegate), `member.absence_cancelled`,
`workspace.group_role.mapped` / `.removed` / `.adopted` (sign-in group to role
mappings), `member.role_changed_by_groups` (a role changed at sign-in from the
person's groups), and `member.passkey_added` / `member.passkey_removed` (every
workspace the person belongs to hears about it; the payload carries the
passkey's name and id, never key material).

### Directory sync (`stable`, webhook and SSE)

When an identity provider keeps people and groups in step through SCIM
(see [`scim.md`](scim.md)): `member.provisioned`, `member.directory_updated`,
`member.reactivated` and `member.deprovisioned` (the person is suspended; the
payload's `openWork` counts what is still in their name so a lead can hand it
over), `workspace.scim_group.created` / `.updated` / `.deleted`, and
`workspace.scim_token.created` / `.revoked` (the token's name only, never the
secret). A role that changes because of the provider's groups is announced as
`member.role_changed_by_groups`.

## Webhook delivery notes

- Subscribe via `api.create_webhook_subscription`; filter with `event_types`
  (empty = all). A name nobody emits is refused (`unknown event type`); the
  accepted names are the catalogue's canonical and wire names, held in
  `internal.webhook_event_names` and pinned to the catalogue by a test. Payloads are HMAC-SHA256 signed
  (`X-Sheetbase-Signature: sha256=<hex>`); verify with a timing-safe
  compare and deduplicate on the event id — retries reuse the same id and
  must not duplicate downstream effects.
- Every delivery also carries `X-Sheetbase-Event-Id` (the same event id in
  a header) so receivers can deduplicate without parsing the body. Replays
  reuse the original body/signature, hence the same idempotency key.
- Deliveries run through the engine in `src/lib/webhook-delivery.ts` with
  exponential backoff, per-endpoint rate budgets (`rate_limit_per_minute`;
  over-budget attempts defer, never drop), and auto-disablement on
  consecutive failures.
- Recovery reconciles **all retained events since each subscription's
  creation**, including events older than 24 hours. It pages beyond 500
  events and checks missing deliveries separately for each subscription.
  Startup and reconnect establish `LISTEN` before reconciliation. The
  periodic sweep repairs missed notifications even without a reconnect.
- Recovery uses the subscription's current active state and event filters.
  Reactivation can therefore deliver matching retained events from a paused
  interval. Events before subscription creation are not backfilled. Deleted
  events cannot be recovered. Missing delivery records use reconciliation;
  terminal delivery records use the explicit replay operations below.
- Workers hold a database transaction lock on one delivery and its
  subscription through the HTTP attempt and result commit. Rollback or
  connection loss releases ownership for another worker. A receiver may
  accept a request before the database result commits, so delivery is
  **at-least-once, not exactly-once**. Receivers must store the event ID and
  apply their effect atomically. Independent receiver destinations should
  deduplicate independently. Delivery order across workers is not guaranteed.
- Exhausted backoff lands in the explicit `dead_letter` state — the DLQ
  surface, listing reason (`error_code`/`error_message`) with the payload
  referenced by delivery id. The retry sweep never picks dead letters up;
  recovery is an explicit operator replay.
- Recover with `api.replay_webhook_delivery` (single terminal delivery) or
  `api.replay_webhook_deliveries` (subscription and/or time-window replay
  of `dead_letter`/`failed`/`delivered` originals; re-running a window is
  safe). Replays are audited via `replay_of_delivery_id` lineage plus a
  `webhook_delivery` change event.
- Diagnose with `api.list_webhook_deliveries` (status/event-type/time
  filters) and `api.get_webhook_endpoint_health` (24h success rate, last
  error, consecutive failures, disable state, retry debt). Re-enable a
  disabled endpoint via `api.update_webhook_subscription` with
  `status: 'active'` (resets `consecutive_failures`).
- `api_client` credentials manage subscriptions and replay under
  `webhooks:read` / `webhooks:write` (see [`external-api.md`](external-api.md));
  `change_events` itself is never externally readable.

## Instruments, connectors and parsers (`stable`, webhook, live feed and pipelines)

Every event below, and the booking, import and `instrument.run.*` events above, can also start a pipeline. The pipeline sweep applies the payload test shown, so `instrument.run.completed` fires only for a run that completed.

| Event                                                                  | Produced by                                                                                                       | `data`                                             |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `instrument.created`                                                   | `instrument` + `create`                                                                                           | `name`, `location`, `qualifiedFor`                 |
| `instrument.updated`                                                   | `instrument` + `update`, when `effect` is `renamed_or_moved`                                                      | `effect`, `changes`                                |
| `instrument.retired` / `.reinstated`                                   | `instrument_state` + `update`, by `effect`                                                                        | `instrumentId`, `name`, `effect`                   |
| `instrument.out_of_service` / `.back_in_service`                       | `instrument_state` + `update`, by `effect`                                                                        | `instrumentId`, `name`, `reason`, `expectedBackOn` |
| `instrument.calibrated`                                                | `instrument_calibration` + `create`                                                                               | `instrumentId`, `performedAt`, `dueAt`             |
| `instrument.qualification_set` / `.qualification_revoked`              | `instrument_qualification` + `update` / `delete`                                                                  | `instrumentId`, `userId`, `validUntil`             |
| `instrument.qualification_requested` / `.qualification_request_closed` | `instrument_qualification_request` + `create` / `update` (closed when `status` is not `pending`)                  | `instrumentId`, `userId`, `status`                 |
| `resource.created`                                                     | `calendar_resource` + `create`, when `resource_type` is not `instrument` (an instrument has `instrument.created`) | the resource row                                   |
| `connector.created` / `.updated`                                       | `connector` + `create` / `update`                                                                                 | the connector row                                  |
| `connector.run.started` / `.completed` / `.failed`                     | `connector_run` + `create` / `update`, by `status` (`succeeded`, `failed`)                                        | the run row                                        |
| `parser.created`                                                       | `parser` + `create`                                                                                               | the parser row                                     |
| `parser.version.created` / `.approved`                                 | `parser_version` + `create` / `update`, when `status` is `approved`                                               | the version row                                    |

## Intentionally excluded

Present in `change_events` but not stable events: `dataset`/`sheet_instance`/
`sheet_definition`/`notebook_template` deletes, `*_version` lifecycle-update
rows, `block`/`record_link` live-sync churn,
booking deletes, and
`webhook_subscription`/`webhook_delivery` self-observation (delivery
machinery must not fan out to itself). The full closed list with reasons is
`INTENTIONALLY_EXCLUDED` in `src/lib/event-catalogue.ts`.
