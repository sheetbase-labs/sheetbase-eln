---
title: Workflow
description: How an agent reviews, proposes and implements a change.
---

# Workflow

Work from a named change and finish its exit criterion. Do not broaden into
adjacent work; land a shared foundation as its own small pull request.

## Before editing

1. Read the feature page for the area, then the contracts and aspects it touches.
2. Read the current implementation and tests. Do not infer present behaviour
   from a plan, a pull request summary or a status page.
3. Confirm the authoritative tables, RPCs, callers and old paths that should be
   removed rather than preserved.

## Reviewing

Trace the path end to end: client → server operation → capability/RLS →
persistence/revision → read or reconstruction. Check stable IDs, one authority,
explicit promotion, version boundaries, server-side enforcement and the absence
of a shadow store. A frozen chart must reconstruct the same meaning; a
permission must be enforced server-side; write-back must reach the canonical
target.

Report findings by severity, each with what is wrong, why it matters, the path
involved and the correction. Then state completion, validation confidence and
the merge recommendation. Do not manufacture findings.

## Implementing

Cover the whole path the change owns: schema, server contract, permissions,
client/API, UI, tests/evidence and documentation. Test semantics, including
failure and workspace isolation. For duplicated contracts (for example
TypeScript and SQL validation), add a parity test.

Run the full applicable validation before hand-off. Distinguish a pre-existing
failure from a regression with evidence; never hide a new failure with an
exclusion.

## Hand-off

State the change and scope, the user or domain outcome, architectural
decisions, removed paths, known limits and validation performed. Update the
relevant hand-maintained feature page under `docs/features/` if ownership or
invariants changed, and regenerate `docs/README.md` with `pnpm docs:generate` if
titles or descriptions changed.

The per-feature pages live in [the documentation index](https://github.com/sheetbase-labs/sheetbase-eln/blob/main/docs/README.md).
