---
title: Studies
description: Studies, their planner and study-level work.
search:
  tags:
    - studies
---

# Studies

A study groups related experiments and a plan. The planner starts, changes and
advances study work.

## Invariants

- A study is a container; the experiment remains the working record.
- Planner steps are proposals until a person acts. An agent can suggest a plan,
  not start or advance a study by itself.
- A study's experiments keep their own revisions and evidence. The study does
  not become a second evidence store.
- Moving or copying work into a study preserves the original identity and
  provenance.

## Where the code is

- `src/features/studies/` — operations, planner cards and copy.
- `src/lib/studies*` — study and planner logic.
- API reference: `docs/api/planner-api.md`, `docs/api/plans-api.md`.

## Tests

- `tests/db/` for studies and planner state.
- `src/features/studies/` tests.
- Browser study and planner journeys.

## Read next

- [Experiments](experiments.md) for the records a study groups.
- [Assistant](../aspects/assistant.md) for the plan and card boundary.
