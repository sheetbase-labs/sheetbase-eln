---
title: People
description: Members, invitations, groups, clients and the client portal.
search:
  tags:
    - people
    - people-admin
    - people-edits
    - custom-roles
---

# People

People covers workspace members, invitations, groups and the client portal.
Admin actions resend an invitation, sign someone out, set a username or manage
a client. People can edit and delete their own comments, and groups can be
renamed.

## Invariants

- A person's identity is their stable user id, not their email or display name.
- An invitation grants what it names and expires. Accepting it is a personal
  act; an agent cannot accept on someone's behalf.
- Groups grant project access; a group is not a role shortcut that bypasses RLS.
- A client user sees only what is shared with their client. Client visibility is
  a separate authority from workspace membership.
- Signing someone out revokes sessions; it does not delete their work.
- A one-time invitation link is never exposed to a token or an agent.

## Where the code is

- `src/features/people/` — members, invitations, groups, clients.
- `src/features/people-admin/` — assistant admin cards.
- `src/features/people-edits/` — edit and delete comments, rename groups.
- `src/features/custom-roles/` — roles the workspace makes itself, built on a built-in role.
- `src/lib/people-*`, `src/lib/client-*`, `src/lib/workspace-*`.
- API reference: `docs/api/people-api.md`, `docs/api/people-edits-api.md`,
  `docs/api/custom-roles-api.md`, `docs/api/workspace-api.md`.

## Tests

- `tests/db/` for membership, invitations, groups and client RLS.
- `src/lib/people-*` and client-sharing tests.
- Browser settings and client-portal journeys.

## Read next

- [Security](../aspects/security.md) for RLS and tokens.
- [Workspace](workspace.md) for settings and backups.
