---
title: API
description: Token access, the allowlist, OpenAPI and the browser proxy.
---

# API

There are two paths, and they are not interchangeable:

- The **browser** calls the same-origin `/api/db/*` proxy. It never calls
  PostgREST directly.
- An **external token** calls the public API described by
  `docs/api/openapi/external-api-v0.json` and the pages under
  [`docs/api/`](../api/external-api.md).

## The allowlist is the contract

A table or function in the `api` schema is reachable by a token only when it is
on the allowlist (`src/lib/lab-api-surface.ts`, `src/lib/public-api-*`) or
listed with a reason in `src/lib/integration-exemptions.ts`. The same list
feeds OpenAPI, the TypeScript and Python SDKs, MCP reads and the docs.

Adding an operation to a feature declaration generates its API entry. The SQL
function itself is a migration; the integration guard fails if a function is
neither declared nor exempt.

## Scopes

Every token carries explicit scopes (`lab:read`, `lab:write`, `datasets:*`,
`schema:write`, `schema:publish`, `admin:*`, and so on). A `*:read` scope must
belong to a read operation. Personal tokens act as their member and inherit RLS;
service credentials act as the workspace service identity.

Never expose attesting acts (signing, approving, deciding, releasing a sample,
"I have read this protocol") or a one-time secret to a token.

## Generated pieces

`pnpm generate` writes the OpenAPI contract, the SDK event vocabulary and the
Python SDK's `_generated/` layer. They are git-ignored; never commit them.

## Checks

- `src/lib/integration-coverage.test.ts` — every `api` table/function is
  allowlisted or exempt, and every allowlisted name appears in `docs/api/`.
- `src/lib/public-api-openapi.test.ts` — the contract matches the operations.
- `tests/api/` — the API acceptance layer against real PostgREST.
- `pnpm sdk:check` — the generated Python layer is current.
