---
title: Operations
description: Deploy, environments, backups, recovery and readiness.
---

# Operations

Two isolated Docker surfaces share one VPS. Do not combine their Compose
projects, databases, volumes or environment files.

| Surface     | URL                           | Deploys                                               |
| ----------- | ----------------------------- | ----------------------------------------------------- |
| Production  | `https://app.sheetbase.co.uk` | Manual dispatch of `.github/workflows/deploy.yml`     |
| Development | `https://dev.sheetbase.co.uk` | Manual dispatch of `.github/workflows/deploy-dev.yml` |

Production and development data stay isolated. Development runs
`SHEETBASE_ENV=development` and `SHEETBASE_DEV_AUTH_FREE=true`; never enable
either in production.

## Deploy contract

Image references are digest-pinned. `pnpm deploy:plan` validates image and
migration compatibility; `pnpm deploy:apply` migrates, starts the app and polls
`/api/health/ready`. A production deploy is a separate, deliberate dispatch;
merging a pull request does not deploy.

## Recovery

Backups, restore drills and workspace export are documented in
[operations](../operations/workspace-export-and-backups.md),
[recovery](../operations/recovery.md) and
[deployment](../operations/deployment.md).

## Checks

- The deploy controller tests are in `scripts/deploy.ts` and its callers.
- `.github/workflows/ci.yml` runs the readiness and migration gates.
- `pnpm check:commits` and `main-health.yml` keep a red main from merging.
