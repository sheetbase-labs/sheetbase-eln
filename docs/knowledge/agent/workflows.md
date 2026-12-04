---
title: Agent Workflows for Sheetbase
status: canonical
last_reviewed: 2026-12-04
---

# Agent Workflows for Sheetbase

How an agent reviews, proposes and implements work. Repository knowledge, not
private conversational history, must be enough for engineering judgement.

## Preparation

1. Read [`../NEXT.md`](../NEXT.md), the single current hand-off, and
   [`../README.md`](../README.md).
2. Read [`../PRODUCT.md`](../PRODUCT.md), [`../DESIGN.md`](../DESIGN.md) and
   [`../ROADMAP.md`](../ROADMAP.md) as the work requires.
3. Search the knowledge base for the concepts affected, then open the named
   roadmap task, accepted ADRs and canonical contracts in full.
4. Inspect the current implementation and tests. Do not infer present behaviour
   from roadmap prose.

History explains why. It does not override a later accepted ADR, an executable
contract or the current priority in `NEXT.md`.

## Canonical discipline

Before adding an object, table, API or model, ask: is there already a canonical
concept; is this a state or configuration of it; would this create a second
authority; can the UI, API and automation all use the same contract? Prefer
extending the canonical concept.

The durable invariants are:

- PostgreSQL, RLS and server operations are authoritative. The UI is one client.
- Stable IDs, not labels or coordinates, carry durable meaning.
- A writable Sheet operation has one authoritative write target.
- Binding is not promotion; promotion is explicit.
- Reuse does not imply shared mutable state; existing instances do not silently
  upgrade when a definition changes.
- Audit history is not frozen evidence.
- There is one capability system, one connector framework, one Pipeline model
  and one ChartSpec model.

There are no production users or data. Remove superseded development-era
contracts instead of preserving aliases, dual reads/writes or compatibility
tests. Do not resurrect anything in
[`../decisions/context/retired-approaches.md`](../decisions/context/retired-approaches.md).

## Reviewing a PR

A review is an independent assessment of the implementation, not the PR
description.

1. Establish intended scope: the named task, its exit criterion, non-goals and
   the ADRs or contracts it touches.
2. Inspect every material changed file and trace the path end to end: client →
   server operation → capability/RLS/validation → persistence/revision →
   read/reconstruction. Trace live and frozen paths when evidence is involved.
3. Check the canonical model: stable IDs, one authority, explicit promotion and
   write-back, correct version and evidence boundaries, server-side enforcement,
   no shadow store and no retired approach.
4. Validate the promise: a frozen chart reconstructs the same meaning; a
   permission is enforced server-side; write-back reaches the canonical target;
   an SDK exercises the public contract rather than reimplementing it.
5. Inspect tests at the right layer: unit, DB/RLS, API, browser and
   evidence/reconstruction. A green component test does not prove the server
   path.
6. Report findings by severity, each with what is wrong, why it matters, the
   path involved and the correction. Then give the completion judgement,
   validation confidence and merge recommendation. Do not manufacture findings
   to look thorough.

## Proposing work

Search first: the user problem, canonical concepts, related roadmap work,
accepted and retired decisions, historical attempts. Then frame the problem in
Sheetbase terms and state what stays unchanged.

Answer the architectural fit before implementation: source of truth; stable
identity; local versus durable/governed; mutable versus versioned; the
capabilities that protect it; the domain operation; how browser, SDK and
automation share it; the provenance required. Propose an ADR for a genuine
durable fork, not for ordinary implementation.

A task states problem and outcome, scope, non-goals, dependencies, contracts,
an implementation outline, required tests/evidence and an exit criterion. One
coherent named task beats partial slices of several.

## Implementing work

Work from the assigned task and read its dependencies. Do not start an adjacent
roadmap item because the code is convenient; small supporting changes belong to
the task.

Before editing, confirm the current path: authoritative tables/RPCs/services,
callers, tests, and old paths that should be deleted. Cover the whole path —
schema, server contract, permissions, client/API, UI, tests/evidence, docs —
unless the task explicitly stops earlier.

Test semantics, not rendering. Add the layers the change touches, including
failure and workspace/permission isolation. For duplicated contracts (for
example TypeScript and SQL validation), add a parity test.

Run the full applicable validation before hand-off. Distinguish pre-existing
failures from regressions with evidence; do not hide a new failure with an
exclusion.

## Hand-off

State the named task and scope, the user/domain outcome, architectural
decisions, removed paths, known limits and the validation performed. Update
`NEXT.md` in the same PR or an immediately following docs PR when the active or
next work changes. Do not claim completion until the exit criterion is met.
