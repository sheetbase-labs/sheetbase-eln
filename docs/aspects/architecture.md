---
title: Architecture
description: The runtime planes, the canonical model and the invariants an agent must not break.
---

# Architecture

Sheetbase is one TypeScript server plus a PostgreSQL database that owns the
truth. The browser is one client, not an authority.

## Planes

| Plane    | Owns                                          | Where                                                |
| -------- | --------------------------------------------- | ---------------------------------------------------- |
| Browser  | Rendering, interaction, local draft state     | `src/routes`, `src/components`                       |
| Server   | Auth, validation, orchestration, SSR          | `src/routes/api`, `src/lib/*.server.ts`              |
| Database | RLS, capabilities, revisions, evidence, audit | `drizzle/`, `src/db/schema.ts`                       |
| API      | The token allowlist over `api.*`              | `src/lib/lab-api-surface.ts`, `src/lib/public-api-*` |

PostgreSQL row-level security and server operations decide access. Hiding a
control in the UI is not a permission boundary. A read that returns nothing may
mean "not visible".

## Invariants

- Stable UUIDs carry identity. Names, folder placement and row positions do
  not.
- One authoritative write target per writable operation.
- A Sheet is a composition; write-back creates Records through canonical
  validation, not a shadow store.
- Binding is not promotion; promotion is explicit.
- Reuse does not imply shared mutable state; existing instances do not silently
  upgrade when a definition changes.
- Audit history is not frozen evidence.
- One capability system, one connector framework, one Pipeline model, one
  ChartSpec model.
- There is no generic Sheet Version.

## Where to read next

- [Data and evidence](data-and-evidence.md) for the object model and versions.
- [`docs/knowledge/architecture/`](../knowledge/architecture/) for the detailed
  contracts.
- [`docs/knowledge/decisions/`](../knowledge/decisions/) for accepted ADRs.
- [Security](security.md) for RLS, tokens and attestation boundaries.

## Checks

- `src/lib/integration-coverage.test.ts` — every `api` table/function is
  allowlisted or exempt with a reason.
- `src/features/features.test.ts` — feature declarations reach the registry,
  copy catalogue and generated indexes.
- The DB test layer proves RLS and workspace isolation.
