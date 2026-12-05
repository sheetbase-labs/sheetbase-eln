---
title: Sheets
description: Sheet definitions and instances, composition, formulas and write-back.
search:
  tags:
    - sheet-cards
    - sheet-composition
---

# Sheets

A Sheet is a spreadsheet-like composition over datasets and record sources,
with local exploratory fields and calculations. A Sheet Definition owns layout
and formulas; a Sheet Instance is one saved composition.

## Invariants

- A Sheet may compose multiple datasets and Model/Record sources. Every sourced
  column and value keeps authoritative provenance; an implicit join by label is
  not canonical.
- Row position is not row identity. Formulas and references use stable ids or
  explicit ranges, not "row 4".
- A writable Sheet operation has exactly one authoritative write target.
  Joined, derived and read-only values never guess a destination.
- Binding is not promotion. Turning an exploratory column into a Dataset or
  Model field is an explicit governed action.
- A Sheet Instance does not silently upgrade when its Definition changes.
- There is no generic Sheet Version; the underlying Dataset Version carries the
  evidence.

## Where the code is

- `src/features/sheet-composition/` — save as dataset and compose.
- `src/features/sheet-cards/` — assistant cards for sheets and layouts.
- `src/lib/formula-*`, `src/lib/sheet-*` — formula IR and calculation.
- `src/components/sheet/` — the grid and cell interaction.
- API reference: `docs/api/models-sheets-templates-api.md`.

## Tests

- `src/lib/formula-ir.test.ts`, `sheet-calculation*.test.ts`.
- `tests/db/` for sheet instances, definitions and write-back.
- `tests/browser/` grid selection, keyboard and parity specs.

## Read next

- [Datasets](datasets.md) and [records](records.md) for the sources.
- [Analysis](analysis.md) for a saved analysis over a snapshot.
