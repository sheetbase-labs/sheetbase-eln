---
title: Workspace
description: Workspace setup, settings and backups.
search:
  tags:
    - workspace
    - workspace-settings
    - backups
    - setup-file
    - plugin-setup
    - plugin-trust
    - plugin-store
---

# Workspace

The workspace owns its people, projects, settings and backups. Setup creates the
starter tables and the first configuration; settings hold the editing,
registration and AI rules; backups copy the whole workspace.

## Invariants

- Workspace identity is a stable id. A setting is scoped to one workspace; there
  is no global override.
- A backup is a copy of the workspace's data and files. A restore replaces the
  workspace, so it is an operator action with an explicit target.
- A backup defaults to the same database. Treat off-host storage, retention and
  RPO/RTO as deployment decisions, not as implied by the button.
- AI settings are human-owned. An agent may propose a change, never apply one.
- Registration and editing rules are enforced server-side; the UI only reflects
  them.

## Where the code is

- `src/features/workspace/` — setup and starter tables.
- `src/features/workspace-settings/` — editing, registration and AI settings.
- `src/features/backups/` — schedule, on-demand backup and health.
- `src/features/workspace-settings/copy.ts` and the settings routes.
- API reference: `docs/api/workspace-api.md`, `docs/api/backup-api.md`.

## Tests

- `tests/db/` for workspace settings and backup metadata.
- `src/features/backups/` and `src/lib/backup-*` tests.
- `scripts/recovery-check.test.ts`, restore drills and `docs/operations/recovery.md`.

## Read next

- [Operations](../aspects/operations.md).
- [People](people.md) for membership.
