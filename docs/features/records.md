---
title: Records
description: Scientific records, models, fields, workflows and result views.
search:
  tags:
    - records
    - record-board
    - record-results
    - record-workflows
    - schema
    - models
    - data-check
    - record-formulas
    - background-tasks
---

# Records

A record is a typed scientific entity: a sample, reagent, instrument or a
workspace-defined type. Its type is a Model, its fields are Model Field
Definitions. The record board and result views present records without creating
another store.

## Invariants

- Stable UUIDs are identity. Names, identifiers and board positions are not.
- A Model Field Definition owns type, unit and validation. Changing a field in
  use is a governed change, not a local override.
- Record workflows move a record through statuses in one of five fixed
  categories. The workspace chooses the statuses; it cannot invent a category.
- A result view joins dataset rows to a record. It does not copy them; the
  dataset remains the source.
- The record board is a view of records by workflow status, not a new record
  collection.
- Archiving a record is reversible; deleting one is not a normal operation.
- Bulk actions on more than 50 records run as a background task on the worker:
  as the person who started it, one record at a time through the same function
  as a single change (so each keeps its own audit entry), in short batches so
  others' saves don't wait. A task can be stopped, undone or retried; a record
  changed since is refused, never overwritten.

## Where the code is

- `src/features/records/` — assistant record cards and reads.
- `src/features/background-tasks/`, `src/lib/background-tasks/` — bulk actions
  in the background; API reference `docs/api/background-tasks-api.md`.
- `src/features/record-board/`, `record-results/`, `record-workflows/`.
- `src/features/schema/` and `models/` — record types, fields and rules.
- `src/lib/model-fields*`, `src/lib/record-workflows*` — validation and status.
- API reference: `docs/api/scientific-records-api.md`,
  `docs/api/models-sheets-templates-api.md`, `docs/api/record-workflows-api.md`.

## Tests

- `tests/db/` for models, fields, workflows and RLS.
- `src/features/record-workflows/` and `src/lib/model-fields` tests.
- Browser specs for the board and result views.

## Read next

- [Datasets](datasets.md) for measurement rows.
- [Sheets](sheets.md) for composition and write-back.
