---
title: Projects
description: Project containers, folders, access, the Inbox and the audit log.
search:
  tags:
    - projects
    - project-access
---

# Projects

A project is the container for a body of work and its access. Folders group
records and other filed objects; the Inbox collects work that needs a person;
the audit log records every change and can be verified.

## Invariants

- A project has a lead, writers and readers. Access is granted through project
  grants and capabilities, not by folder placement.
- A folder that holds records cannot be deleted; deleting one only removes an
  empty grouping. That is why the delete is allowed to an agent behind a
  confirmation.
- Inbox, follows, notification preferences and recent views are personal. A
  service credential has no person, so it cannot read them.
- The audit log is append-only. "Verify" checks the chain and signatures; it
  does not rewrite or repair it.
- A trail kept as evidence is frozen. The audit log itself is not evidence.

## Where the code is

- `src/features/projects/` — projects, folders, Inbox, audit, SQL logins.
- `src/features/project-access/` — grants, review rules, edit-access requests.
- `src/lib/project-access*`, `src/lib/audit*` — the server and chain logic.
- API reference: `docs/api/projects-api.md`.

## Tests

- `src/features/projects/events.test.ts`, `cards.server.test.ts`.
- DB tests for project grants and RLS: `tests/db/`.
- `src/lib/audit-verification` tests and `pnpm audit:verify`.

## Read next

- [Architecture](../aspects/architecture.md), [security](../aspects/security.md).
- [People and workspace](people.md) for membership and roles.
