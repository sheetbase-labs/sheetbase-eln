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

## Results at a limit

A result such as `<LOD`, `<0.5` or `>ULOQ` is kept as a value, not as text that
breaks the column. In a sheet it is stored as the sign and the number exactly
as typed (`<0.50`) or the sign and label (`<LOD`), and a column of numbers can
hold them beside plain numbers, and so can a column set to a number type. A column of
only limits stays text.

- Charts and statistics count `<n` at half the limit and `>n` at the limit, leave
  out a limit with no number, and say so under the chart and in the analysis
  source pane ("2 of 4 Titre results are at a limit, counted at half the limit").
  When more than half sit at a limit the note says the mean and spread are
  unreliable.
- A calculation refuses a limited input with a clear message rather than guessing.
- Saving a sheet as a dataset, and importing a file, turns the column into a number
  column plus a text column named `<column> limit` holding `<`, `>` or `<LOD`.
  Charts and analyses pair the two by name. An export carries both columns, so a file
  round-trips.
- Code: `src/lib/censored-value.ts` (the one parser and policy),
  `src/lib/import-infer.ts` `splitLimitColumns`, `src/lib/chart-data.ts`
  `applyLimitColumns`, `src/lib/chart-sheet-source.ts`.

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
