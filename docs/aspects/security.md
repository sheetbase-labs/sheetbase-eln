---
title: Security
description: Auth, RLS, tokens, secrets and attestation boundaries.
---

# Security

PostgreSQL row-level security and server-side capabilities are the authority.
The UI is a client. A missing row is not proof that an object does not exist;
say "not available".

## Identity

Better Auth provides GitHub OAuth, company SSO and database-backed sessions.
Every request carries a workspace and a person (or a scoped service identity).
`SECURITY DEFINER` functions must re-establish the caller and workspace checks
explicitly and fail closed when identity, scope or mapping is ambiguous.

## Tokens

External credentials carry explicit scopes. Personal tokens act as their
member and inherit member RLS; service credentials act as the workspace service
identity. The token allowlist is the API/MCP boundary, not a UI feature.

Never expose to a token:

- signing, approving, deciding or releasing a sample;
- submission or publication of evidence;
- a one-time secret, such as an invitation link.

Schema authoring is `schema:write`; publishing a version is `schema:publish`;
the person behind the token still needs the right to do it.

## Secrets and delivery

Never put secret values in an issue, pull request, log, commit, screenshot or
agent message. Gitleaks scans staged changes and the commits a pull request
adds. Rotate a leaked secret; do not allowlist it.

## Checks

- `tests/db/` — RLS and workspace isolation.
- `src/lib/agent-operations.test.ts` — proposal and approval boundaries.
- `scripts/lib/commit-rules.mjs` and gitleaks — attribution, author and secrets.
- `security.yml` — dependency and code scanning.

See [operations/security.md](../operations/security.md).
