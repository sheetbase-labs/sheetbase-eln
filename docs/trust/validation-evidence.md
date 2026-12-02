---
title: Validation evidence summary
description: What Sheetbase tests, what its validation pack proves on your install, and what a regulated lab still has to supply.
---

# Validation evidence summary

For a lab that has to validate its notebook. It is an input to your validation
plan, not a certificate: nothing here says Sheetbase or your lab complies with
21 CFR Part 11, EU Annex 11, GxP or any other rule. Your quality team decides
what is enough for your use.

## Three kinds of evidence

| Kind                       | What it is                                                                                                             | Where it lives                                                      | Who produces it                                      |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------- |
| **Automated tests**        | Unit, database, API and browser tests run on every change; the database layer runs against a real PostgreSQL.          | The repository, and the CI run of the release commit.               | Us, every change.                                    |
| **Install checks (IQ/OQ)** | 15 checks that the running system, its database and its regulated settings are what the release expects.               | Settings > Validation, with each run kept forever and unchangeable. | Your install, when your people run it.               |
| **The validation pack**    | A signed zip: requirements, the trace to tests, system facts, an IQ/OQ protocol with sign-off blocks, and recent runs. | Settings > Validation > Download validation pack.                   | Your install. Verify offline with `node verify.mjs`. |

The page and pack need Regulated lab turned on. They are described in
[Validation pack](../operations/validation-pack.md).

## What is traced to tests

Fifteen plain-language requirements are each tied to the tests that cover them.
The trace is generated from `// @requirement VAL-...` lines in the tests
(`pnpm validation:trace`), and `pnpm check` fails when it is out of date, so it
cannot drift quietly. Coverage as of this commit:

| Requirement | Says                                                                 | Tests (layer)                       | Install check            |
| ----------- | -------------------------------------------------------------------- | ----------------------------------- | ------------------------ |
| VAL-ID-01   | Own accounts; sessions idle out (30 min regulated)                   | 2 database                          | `oq.session_idle`        |
| VAL-ACC-01  | Only the workspaces and records your role allows; no cross-workspace | 3 database                          | `oq.workspace_isolation` |
| VAL-AUD-01  | Audit trail of who, what, when; entries cannot be edited or deleted  | 2 database                          | `oq.audit_immutable`     |
| VAL-AUD-02  | Audit entries hash-chained; chain checked on a schedule              | 3 database                          | `oq.audit_chain`         |
| VAL-SIG-01  | Signature bound to one frozen revision, with signer, meaning, method | 3 database, 1 browser               | `oq.signed_revisions`    |
| VAL-SIG-02  | Signer identity verified by another administrator; no self-review    | 2 database, 1 browser               | `oq.regulated_settings`  |
| VAL-SIG-03  | Signatures cannot be edited; approval locks the record               | 2 database                          | `oq.signature_immutable` |
| VAL-REV-01  | A submitted revision is immutable evidence                           | 1 database, 1 browser               | `oq.signed_revisions`    |
| VAL-CHG-01  | A reason is kept for every change in a regulated lab                 | 2 database                          | `oq.regulated_settings`  |
| VAL-EXP-01  | Readable export with checksums                                       | 1 unit, 1 database                  | `oq.export_key`          |
| VAL-EXP-02  | Whole-workspace backup and restore                                   | 2 database                          | `iq.migrations`          |
| VAL-TS-01   | Independent RFC 3161 timestamp per signature                         | 1 unit, 1 database                  | `oq.timestamps`          |
| VAL-TS-02   | Signed export bundle verifies offline                                | 1 unit                              | `oq.export_key`          |
| VAL-PRT-01  | Protocol training and acknowledgement tracked per version            | 2 database, 1 browser               | none                     |
| VAL-IQ-01   | Installed app, schema and services match the release; clock agrees   | none (checked on your install only) | six `iq.*` checks        |

Around that sit the database security invariants in
[Security posture](../operations/security.md) (row-level security on every
table, function permissions, role boundaries), asserted by
`tests/db/plat-03-security-audit.test.ts`.

## Where this is thin

Stated so a reviewer does not have to find it.

- **Backup and restore (VAL-EXP-02).** The tests prove the archive and the
  upgrade backup. The install check for it only looks at migrations; it does
  not restore anything. The full restore drill exists
  ([Recovery](../operations/recovery.md)) but has **not been recorded against
  the hosted demo or any customer server**. A lab should run it once and keep the
  report.
- **VAL-IQ-01 and VAL-PRT-01** have no install check or no automated test,
  respectively. The first is covered by the install checks themselves; the
  second by tests only.
- **Workflows are new.** Custom record workflows let an administrator change
  what "done" means. The tests cover signing and review on the standard
  statuses, and a regulated-lab guard requires an audit reason when a status
  moves. There is **no test yet that proves a custom workflow cannot be used to
  skip a signature or a review across every kind of record.** Until there is,
  a regulated lab should treat workflow changes as a change-controlled action
  and keep the default workflow for signed record kinds.
- **A test layer skips itself when a tool is missing.** The timestamp sweep in
  `tests/db/trusted-timestamps.test.ts` is skipped where `openssl` is not
  installed; CI installs it. Check the CI log for the release commit rather than
  assuming.
- **Not an independent assessment.** Nobody outside the project has audited the
  tests, the requirements or the pack. A buyer's own validation team is the
  first outside reader.

## What your lab still supplies

The checks run from the server against its own database. They do not see your
network, backups, SOPs, training records or how people work. Your validation
plan covers those, using the pack's protocol and sign-off blocks.

## A suggested validation run

1. Turn on Regulated lab. Install the release you intend to use.
2. Run the installation and operation checks (Settings > Validation) and keep
   the run, which is immutable.
3. Download the validation pack. Verify it (`node verify.mjs`) and compare the
   key fingerprint with Settings > Audit > Trusted timestamps.
4. Have your people complete the IQ/OQ protocol in the pack and sign it.
5. Run the restore drill against a backup of your own server and keep
   `restore-drill.json`.
6. File the pack, the drill report and the CI result for the release commit
   together.
