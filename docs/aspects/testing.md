---
title: Testing
description: The test layers, the commands, and the isolation rules.
---

# Testing

Tests prove semantics at the layer that owns them. A green component test does
not prove the server path.

| Layer              | Command             | Proves                                               |
| ------------------ | ------------------- | ---------------------------------------------------- |
| Unit and component | `pnpm test`         | Pure logic and rendered behaviour                    |
| Database           | `pnpm test:db`      | RLS, migrations, versions, evidence, real PostgreSQL |
| API                | `pnpm test:api`     | Public API, PostgREST, webhooks, MCP HTTP            |
| Browser            | `pnpm test:browser` | Journeys, phone layout, menus, safe areas            |
| Full gate          | `pnpm validate`     | Check, lint, typecheck, unit tests, build            |

## Isolation

Unit files share one environment per worker (`isolate: false`) and run in random
order. `tests/unit/setup.ts` restores rendered trees, shared reads, React Query
state, modules, mocks, globals, timers, storage and the DOM after every file.

- Stub a global with `vi.stubGlobal`; `pnpm check:test-globals` fails a direct
  assignment.
- Module-level state that outlives a component exports a reset the test calls in
  `afterEach`.
- Every test sets up its own data and triggers its own effects.
- A failure that appears only in some orders prints its seed. Rerun with
  `pnpm test --sequence.seed=<seed>` and fix the leftover state; never retry,
  skip or widen a timeout.

## Adding a feature

The surface tests derive their totals from declarations, so no count needs
updating. Add a DB test when the change owns a table, RLS rule or revision; add
an API test when it owns an endpoint; add a browser journey when it owns a user
workflow.

See [development/testing.md](../development/testing.md) for the full matrix.
