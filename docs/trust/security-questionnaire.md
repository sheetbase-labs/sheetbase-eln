---
title: Security questionnaire
description: Plain answers to the questions most vendor security reviews ask, with what backs each answer and where Sheetbase falls short.
---

# Security questionnaire

Answers a buyer's security team can paste into their own form. They describe
the product as built, from this repository, and say so when a control belongs
to whoever runs the server. Sheetbase is self-hosted, so the host, network,
disk encryption and backups-off-host are the operator's. Where there is a gap it
is written as a gap.

Last checked against `main` on 7 December 2026. A control described as tested
names the test; a control described as documented has no automated check.

## Company and assurance

| Question                                | Answer                                                                                                                                   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| SOC 2, ISO 27001 or similar report?     | **No.** None exists.                                                                                                                     |
| Independent penetration test?           | **No.** Deferred until there are production users; see [Security posture](../operations/security.md). Internal boundary tests run in CI. |
| Vulnerability disclosure contact?       | Not published yet. Needs a security address and policy before a first customer.                                                          |
| Customer references?                    | None can be named yet.                                                                                                                   |
| Is there a hosted service we would use? | Sheetbase is software you run. The public demo (sheetbase.dev) is a disposable test bed with demo data and must not hold real data.      |

## Hosting and data

| Question                    | Answer                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Where does data live?       | In your PostgreSQL database and your file storage (local volume or S3-compatible), on infrastructure you choose. No data is sent to us.                                                                                                                                                                                                                           |
| Encryption in transit       | TLS terminated by your reverse proxy or tunnel. Cookies are `Secure` and HTTP-only. Documented, operator-configured.                                                                                                                                                                                                                                              |
| Encryption at rest          | Inherited from your disk or object store. The application does not add its own layer to the database. Secrets are hashed (tokens, API keys) or sealed (connector secrets).                                                                                                                                                                                        |
| Multi-tenancy and isolation | One database, workspace isolation by PostgreSQL row-level security on every table with workspace data. Asserted by `tests/db/plat-03-security-audit.test.ts` and `tests/db/workspace-rls.test.ts`.                                                                                                                                                                |
| Data export and exit        | Whole-workspace ZIP (NDJSON plus every file, with hashes), per-record `.eln`, CSV and evidence packages. [Export and backups](../operations/workspace-export-and-backups.md). Tested.                                                                                                                                                                             |
| Data deletion               | Records are retained by design (audit trail 15 years). There is no documented per-person erasure procedure yet; a lab needing one should raise it before adoption.                                                                                                                                                                                                |
| Backups                     | Scheduled in-app archives (daily by default, keep 7) and operator `pg_dump` backups with hash manifests. An admin can send a copy to a separate S3-compatible bucket from Settings → Backups and export, and every backup is checked after it is written. A restore drill exists and is tested; **key separation and the choice of provider are the operator's.** |
| Retention                   | Audit 15 years (DEC-04). Other retention is set by the lab.                                                                                                                                                                                                                                                                                                       |
| Data residency              | Wherever you host. Optional AI providers and timestamp services are outbound only (below).                                                                                                                                                                                                                                                                        |

## Identity and access

| Question                 | Answer                                                                                                                                                                                                                                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SSO                      | OIDC and SAML 2.0, plus GitHub OAuth and an emailed single-use link. [Single sign-on](sso.md). Tested.                                                                                                                                                                                                                               |
| MFA                      | The identity provider's policy for SSO. TOTP and passkeys for the emailed-link route. Signing a record asks again for a separate signing credential.                                                                                                                                                                                 |
| Provisioning and leavers | SCIM 2.0 users and groups; deprovisioning suspends at once. Tested.                                                                                                                                                                                                                                                                  |
| Passwords                | Sign-in has no passwords (password routes are disabled). The signing password is a separate credential with lockout.                                                                                                                                                                                                                 |
| Roles                    | Owner, admin, steward, member and viewer roles, client accounts, and project-level access on top (see [Workspace roles](../subsystems/governance-roles.md); scientist, analyst and reviewer are labels that currently share member rights); roles can come from identity-provider groups. Enforced in the database, not only the UI. |
| Session control          | Database-backed, revocable sessions; idle timeout 30 minutes in a regulated lab, 12 hours otherwise. Tested (`tests/db/auth-session.test.ts`).                                                                                                                                                                                       |
| Machine access           | Personal and service tokens, scoped, hashed at rest, shown once, revocable; JWTs live at most 300 seconds. Rate-limited exchange.                                                                                                                                                                                                    |
| Privileged admin         | Capability checks inside every privileged database function; a token cannot grant itself capabilities (`tests/db/core-h1-capability-mask.test.ts`).                                                                                                                                                                                  |

## Application security

| Question                   | Answer                                                                                                                                                                                                                                              |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Secure development         | Typed code, pre-commit secret scanning (gitleaks), required CI on every change: checks, tests, API acceptance. Changes are reviewed through pull requests.                                                                                          |
| Dependency vulnerabilities | `pnpm audit --prod --audit-level=high` runs on pushes to `main`, weekly, and as a gate on deploy. The critical advisory that failed the check on 1 December was fixed on 2 December and the check has passed since; the latest run is the evidence. |
| Static analysis            | Oxlint and a custom rule set run in CI. **CodeQL is not enabled.**                                                                                                                                                                                  |
| Browser protections        | Per-request nonce CSP in production (no `unsafe-inline` scripts), `nosniff`, referrer policy, frame restriction, permissions policy. [Security headers](../operations/security-headers.md). Tested.                                                 |
| Injection and API surface  | Browser data goes through one same-origin proxy with a path allowlist and query validation; no direct database access from the browser. Database functions pin `search_path`.                                                                       |
| Rate limiting              | Per-principal fixed window (default 600 per minute) on the API proxy and file routes; credential exchange limited separately.                                                                                                                       |
| File uploads               | Server-generated storage keys, size caps, checksum pinning. **No antivirus scanning**; deliberately deferred.                                                                                                                                       |
| Outbound requests          | Connectors go through a host policy (http/https only, no credentials in URLs, private hosts need an allowlist) to limit server-side request forgery.                                                                                                |
| Logging and audit          | Structured logs with secrets redacted. A tamper-evident hash-chained audit trail, verified nightly; entries cannot be edited or deleted. [Audit verification](../operations/audit-verification.md). Tested.                                         |
| Metrics and health         | Metrics need a bearer token in staging and production; health endpoints expose no secrets.                                                                                                                                                          |

## AI and subprocessors

| Question                      | Answer                                                                                                                                                                                              |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Is AI used on our data?       | Only if an admin turns it on. The workspace has a kill switch, an explicit consent to send data to a cloud provider, per-call limits, and flags that only reduce access. [AI](../operations/ai.md). |
| Which providers?              | Whichever profile you configure: OpenRouter, Anthropic, an OpenAI-compatible or a local endpoint. Sheetbase does not add a provider of its own, and sends nothing to one unless configured.         |
| Does AI write to our records? | Changes go through confirm cards a person approves; an AI action can be undone. Signing, approving and releasing stay with people.                                                                  |
| Other outbound calls          | Optional RFC 3161 time-stamping (only a SHA-256 fingerprint leaves), SMTP for emailed links, GitHub or your identity provider for sign-in, any connectors you add. No telemetry to us.              |

## Resilience and operations

| Question          | Answer                                                                                                                                                                                                                                                                                                                       |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RPO and RTO       | Not committed. They follow from the backup schedule you set (daily by default) and your restore practice. We have not published a figure.                                                                                                                                                                                    |
| Restore evidence  | The drill and its tests exist ([Recovery](../operations/recovery.md)). A run against the live demo database on 2 December 2026 passed: the dump restored, every table's row count matched and the app booted on the restore ([report](../operations/railway-restore-drill.md#results)). Customer servers need their own run. |
| Monitoring        | Health, readiness and metrics endpoints and alert rules for operators. [Observability](../operations/observability.md).                                                                                                                                                                                                      |
| Upgrades          | Digest-pinned images; migrations run as a one-shot with a backup gate before applying; rollback by previous image digest. [Deployment](../operations/deployment.md).                                                                                                                                                         |
| Incident response | No published process. Needs writing before a first customer.                                                                                                                                                                                                                                                                 |
| Support and SLA   | None defined yet.                                                                                                                                                                                                                                                                                                            |

## Gaps in one list

1. No independent assurance (SOC 2, ISO 27001, penetration test).
2. No disclosure policy, incident process, support terms or SLA.
3. No CodeQL, no antivirus scanning of uploads.
4. The restore drill has been recorded on the demo only, not on a customer server; RPO and RTO are not stated.
5. No documented per-person data erasure.
6. One SAML provider per install; no IdP-initiated sign-in or single logout.
7. No reference customers.
