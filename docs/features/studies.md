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

## What a study page holds

- **Details**: question, dates, projects, experiments (each with its status)
  and the kept versions of the plan.
- **Milestones**: dates the study has to hit. They are planner tasks of type
  milestone filed under the study (`study_tasks.study_record_id`), shown on the
  same timeline and status words as a project's milestones. A study's own
  milestones need no project and do not show on a project's Milestones page.
  A study milestone is marked done by hand: it has no conditions, phases or
  client sharing, which belong to a project's delivery plan.
- **Results**: every dataset row that points at one of the study's
  experiments, with a count for each experiment (`study_results`). Rows come
  from the same link columns as a record's Results tab.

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
- API reference: `docs/api/planner-api.md`, `docs/api/plans-api.md`, `docs/api/study-results-api.md`.

## Tests

- `tests/db/` for studies and planner state.
- `src/features/studies/` tests.
- Browser study and planner journeys.

## Read next

- [Experiments](experiments.md) for the records a study groups.
- [Assistant](../aspects/assistant.md) for the plan and card boundary.
