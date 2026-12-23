---
title: Inventory and units
description: Material stock, sample storage, the unit table and what a lab adds to it.
search:
  tags:
    - reagents
    - sample-storage
    - units
    - vocabulary
    - term-lists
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
- A shared term list (`term_lists`, `term_list_terms`) is a lab-wide set of
  choices. A term's `key` is the value a record stores and never changes; its
  label, order and public ontology term (`ontology`, `iri`) can. A field uses a
  list through its choices source `{kind: 'vocabulary', vocabularyId}`.
- What a field means (description, unit with UCUM code, list, terms, ontology
  links) is read in one place, `list_field_meanings` / `src/lib/field-meaning.ts`.
  Anything that sends data out reads it there and never rebuilds it.

## Where the code is

- `src/features/reagents/` — material stock and attention counts.
- `src/features/sample-storage/` — storage and sample taking.
- `src/features/units/` — the unit table and conversions.
- `src/features/vocabulary/` — units and storage unit types a lab adds.
- `src/features/term-lists/` — shared term lists and the field-meaning read.
- `src/lib/units*`, `src/lib/materials*`, `src/lib/storage*`.
- API reference: `docs/api/materials-stock-api.md`, `docs/api/units-api.md`, `docs/api/vocabulary-api.md`, `docs/api/term-lists-api.md`.

## Tests

- `tests/db/` for movements, storage and sample lineage, and
  `tests/db/workspace-units-storage-types.test.ts` for added units and types, and
  `tests/db/term-lists.test.ts` for shared lists and field meanings.
- `src/lib/units` tests and conversion parity.
- Inventory screens in the browser journeys.

## Read next

- [Datasets](datasets.md) for measured values and units.
- [Records](records.md) for material record types.
