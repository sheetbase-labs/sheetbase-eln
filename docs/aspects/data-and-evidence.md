---
title: Data and evidence
description: The durable objects, live versus pinned reads, and the acts that create evidence.
---

# Data and evidence

The durable objects and their identity:

| Object   | Owns                                                                                                                           | Identity                          |
| -------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| Project  | A body of work and its access                                                                                                  | Stable UUID                       |
| Record   | A typed scientific entity; its type is a Model, its fields are Model Field Definitions                                         | Stable UUID and identifier        |
| Notebook | Scientific narrative made of typed blocks, linked to records, datasets, analyses and files                                     | Stable UUID                       |
| Dataset  | A typed table; columns from a Dataset Schema Version, rows are values                                                          | Stable UUID; Version is immutable |
| Sheet    | A spreadsheet-like composition: Definition owns layout/formulas, Instance is one saved composition; write-back creates Records | Stable UUID                       |
| Analysis | A saved definition over a pinned Dataset Version                                                                               | Stable UUID                       |
| Revision | A submitted, frozen notebook revision; signatures bind a person to it                                                          | Stable revision id                |

Canonical sources: [`knowledge/PRODUCT.md`](https://github.com/sheetbase-labs/sheetbase-eln/blob/main/docs/knowledge/PRODUCT.md) and
[`knowledge/architecture/`](https://github.com/sheetbase-labs/sheetbase-eln/blob/main/docs/knowledge/architecture/).

## Live versus pinned

A live read reflects current state. A Dataset Version or frozen analysis is an
immutable snapshot. State which one a claim used; never mix them. Cite the
version pin when one exists.

## Acts

Draft → review → submit → sign are different acts:

- an edit changes a working draft;
- a submission freezes a revision;
- a signature attests to the frozen revision;
- a correction after signature is an amendment, not a silent edit.

AI output is never a signature, approval, submission or authoritative result.
It is a draft or explanation a person reviews.

## Checks

- `tests/db/` proves version, revision and RLS semantics against real
  PostgreSQL.
- `scripts/sync-dataset-snapshots.test.ts` and the analysis tests prove pinned
  reconstruction.
- The evidence and signing journeys are in `tests/browser/journeys/`.
