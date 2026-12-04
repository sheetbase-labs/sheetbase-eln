---
title: Design
description: Visual language, tokens, shared components and the design workflow.
---

# Design

The application is dense, calm and work-first. The scientific record is the
strongest object on the page; navigation and metadata support it. Reduce space
before legibility; use progressive disclosure rather than giant forms.

## Rules that matter to code

- Every user-facing string comes from `src/copy` and is read through `t()`.
  `pnpm check:copy` fails text typed into a component.
- Dates, people and statuses use `#/lib/format-date`, `Person` and `statusWord`.
  `pnpm check:dates` fails a hand-formatted value.
- Tables use the shared `Table` components. `pnpm check:tables` fails a raw
  table or a hand-built grid, except a picture of positions with an explicit
  opt-out.
- Semantic colour: status is never colour alone. Motion respects
  `prefers-reduced-motion`.
- Build from existing shared components and tokens before adding a primitive.

## Where to read next

- [`knowledge/DESIGN.md`](../knowledge/DESIGN.md) — the full visual language.
- [`development/sheetbase-components.md`](../development/sheetbase-components.md)
  — the shared kit.
- [`knowledge/design/`](../knowledge/design/) — component comparison records.
- The product-design workflow lives in the version-pinned `.agent/design`
  submodule (`git submodule update --init .agent/design`).

## Checks

- `pnpm check:copy`, `check:dates`, `check:tables`, `check:colours`.
- React Doctor and the browser journeys.
- `tests/browser/phone` — iPhone size, safe areas and the simulated keyboard.
