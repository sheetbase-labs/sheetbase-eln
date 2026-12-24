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
    - move-in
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
- A lab move from another system checks every row before anything is saved,
  saves in batches of 500 in the background, and never backdates: an item's
  own created date and creator are the move. The old system's dates, people and
  approvals are kept as text in `moved_in_origins`. Its people are never users
  or signers. Undo archives, never deletes.

## Where the code is

- `src/features/workspace/` — setup and starter tables.
- `src/features/workspace-settings/` — editing, registration and AI settings.
- `src/features/backups/` — schedule, on-demand backup and health.
- `src/features/move-in/` and `src/lib/move-in/` — moving a lab in: the checker, the background runner and the assistant cards.
- `src/features/workspace-settings/copy.ts` and the settings routes.
- API reference: `docs/api/workspace-api.md`, `docs/api/backup-api.md`,
  `docs/api/lab-move-api.md`.

## Tests

- `tests/db/` for workspace settings, backup metadata and lab moves
  (`lab-move-in.test.ts`).
- `src/features/backups/` and `src/lib/backup-*` tests.
- `scripts/recovery-check.test.ts`, restore drills and `docs/operations/recovery.md`.

## Read next

- [Operations](../aspects/operations.md).
- [People](people.md) for membership.
