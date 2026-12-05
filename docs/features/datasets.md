---
title: Datasets
description: Typed tables, schema versions, snapshots, measurement tables and intake.
search:
  tags:
    - datasets
    - dataset-cards
    - measurement-results
    - data-in
---

# Datasets

A dataset is a typed table. Columns come from a Dataset Schema Version, rows are
values, and a Dataset Version is an immutable snapshot used by analysis and
evidence.

## Invariants

- A schema change creates a new version. Existing rows keep the interpretation
  they were written with; a unit is never guessed or relabelled.
- A Dataset Version is immutable. A pinned analysis or chart cites the version
  it used, and must reconstruct the same meaning.
- Live rows and a pinned snapshot are different reads. Never mix them in one
  claim or one chart.
- Measurement tables are datasets with a declared kind; result reads across
  datasets keep the dataset and snapshot of each row.
- Import records the worksheet choice and interprets units explicitly. A failed
  or partial intake is visible, not silently dropped.
- Write-back to a Model creates Records through canonical validation; a sheet
  cell is not a database value until that happens.

## Where the code is

- `src/features/datasets/` — dataset and measurement-table operations.
- `src/features/dataset-cards/` — assistant cards for rows and columns.
- `src/features/measurement-results/` — cross-dataset result reads.
- `src/features/data-in/` — import and open-in-sheet flows.
- `src/lib/dataset-*`, `src/lib/import-*` — schema, snapshots and parsers.
- API reference: `docs/api/datasets-api.md`, `docs/api/measurement-results-api.md`.

## Tests

- `tests/db/` for schema versions, snapshots and row writes.
- `src/lib/dataset-*` and `src/lib/import-parse.test.ts`.
- `scripts/sync-dataset-snapshots.test.ts` and the analysis reconstruction tests.

## Read next

- [Analysis](analysis.md) for pinned reads.
- [Sheets](sheets.md) for composition and write-back.
