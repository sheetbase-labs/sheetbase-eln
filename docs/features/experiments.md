---
title: Experiments
description: Experiment parts, readiness, blockers, reviews and approvals.
search:
  tags:
    - experiments
    - experiment-edits
    - blockers
    - submit-readiness
    - approvals
    - review-integrity
---

# Experiments

An experiment is the working container: parts, gates, plans, blocks, series,
quality control and reviews. Readiness and blockers say what still stands
between the work and submission.

## Invariants

- A submission freezes a revision. A review and a signature are separate acts;
  neither is implied by the other.
- Readiness findings are computed from current state, not stored as a second
  truth. A cleared finding disappears when the cause is cleared.
- An approval decision records who decided, on which revision, and with what
  authority. An agent token cannot sign, approve or submit.
- Editing an experiment from the assistant goes through the same operations and
  capabilities as the UI; there is no separate write path.
- A correction after signature is an amendment.

## Where the code is

- `src/features/experiments/` — experiment operations, reviews, aliases.
- `src/features/experiment-edits/` — the assistant's edit cards.
- `src/features/blockers/` and `src/features/submit-readiness/` — what is open.
- `src/features/approvals/` — approval decisions a personal token may make.
- API reference: `docs/api/experiments-reviews-api.md`,
  `docs/api/submit-readiness-api.md`.

## Tests

- `tests/db/experiment-readiness.test.ts` and the review DB tests.
- `src/components/overview/readiness.test.ts` — findings and wording.
- Browser journeys under `tests/browser/journeys/` for review and submission.

## Read next

- [Data and evidence](../aspects/data-and-evidence.md).
- [Notebook](notebook.md) for the narrative and blocks.

A notebook waiting for review is held still. Edits are refused until the
submission is withdrawn or changes are requested, and signing is refused if the
live notebook no longer matches the submitted version
(`src/features/review-integrity/`, see the
[review integrity API](../api/review-integrity-api.md)).
