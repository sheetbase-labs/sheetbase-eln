---
title: Inventory and units
description: Material stock, sample storage, the unit table and what a lab adds to it.
search:
  tags:
    - reagents
    - sample-storage
    - units
    - vocabulary
---

# Inventory and units

Material stock is a movement ledger: receipts, consumption, adjustments and
attention counts. Sample storage records where a sample is and what was taken
from it. Units define the vocabulary values carry.

## Invariants

- Stock is the sum of movements, not a mutable balance that can be edited into
  disagreement with the ledger.
- A movement names its material, quantity, unit and reason. It never rewrites a
  past movement; a correction is a new movement.
- Taking part of a sample creates a child with its own identity and provenance.
  It does not relabel the parent.
- A unit is semantic. A value stores its magnitude and unit; changing the display
  unit does not relabel the stored magnitude.
- The unit table is shared. Do not keep a feature-local unit list.
- A lab's own units (`workspace_units`) and storage unit types
  (`storage_unit_types`) add to the built-in ones and never replace them. A
  symbol or spelling means one unit, so it can't repeat a built-in or another of
  the workspace's. The database resolves built-ins first, then the workspace's.

## Where the code is

- `src/features/reagents/` — material stock and attention counts.
- `src/features/sample-storage/` — storage and sample taking.
- `src/features/units/` — the unit table and conversions.
- `src/features/vocabulary/` — units and storage unit types a lab adds.
- `src/lib/units*`, `src/lib/materials*`, `src/lib/storage*`.
- API reference: `docs/api/materials-stock-api.md`, `docs/api/units-api.md`, `docs/api/vocabulary-api.md`.

## Tests

- `tests/db/` for movements, storage and sample lineage, and
  `tests/db/workspace-units-storage-types.test.ts` for added units and types.
- `src/lib/units` tests and conversion parity.
- Inventory screens in the browser journeys.

## Read next

- [Datasets](datasets.md) for measured values and units.
- [Records](records.md) for material record types.
