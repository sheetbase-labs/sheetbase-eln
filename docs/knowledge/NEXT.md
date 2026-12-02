---
title: Sheetbase Current Work
status: canonical
last_reviewed: 2026-12-02
---

# Sheetbase — Current Work

**Every Roadmap 4 active task is recorded complete.** The work is
merged to `main` as `10a84a42` (PR #220, 11 October 2026); the branch was
`GWP/roadmap-4-shell`. Its [reconciliation](roadmap-4/RECONCILIATION.md) covers
all 86 original tasks and its evidence and limits still stand: task completion is
not release acceptance. That handoff deferred visual and browser acceptance;
the scoped closure below now includes executable acceptance for assigned paths.
The [Roadmap 4 handoff](roadmap-4/NEXT.md)
owns its queue.

**Smooth-journeys work (19–20 October 2026).** After Roadmap 4, PRs #235–#244
worked through the cross-page user-journey audit (158 journeys): one experiment
frame, the Inbox as a work queue, bench and lab flows, dataset snapshots as
analysis sources, compare across datasets, qualification requests, the
conclusion block and server-side search. CORE-01..14 run as Playwright specs in
`tests/browser/journeys/`. The October journey map predates that work, so
re-check a journey against the current screens before treating it as open.
This is source and local-test evidence, not release acceptance.

[Roadmap 5](roadmap-5/README.md) records all 22 interface-closure tasks
implemented through PR #222, including the additional R5-CONFIG-06. Its
[programme map](roadmap-5/PROGRAMME_MAP.md) records implementation, not
whole-programme acceptance. It keeps no competing queue. The separate, unnumbered
[complete scientific workflows](proposals/scientific-workflows/README.md) proposal covers
scientific depth and no longer owns the Roadmap 5 number.

This is a local source and documentation assessment. It does not establish
merge, current hosted CI, deployment or production acceptance. Earlier branch
and PR #176 status belongs to the [pipeline handoff](handoffs/python-sql-pipelines.md),
not the current-checkout summary.

## Where things stand (2 December 2026)

This section supersedes the dated sections below it where they disagree. Those
describe the 22 October closure and are kept as history; re-check any item
against current source before treating it as open.

Evidence base: `main` at `ed4f7ff` (1 December 2026) and merged PRs through #795.
Everything below is source, test and demo evidence, not independent acceptance.

- **Since 22 October** the work moved from roadmap closure to product refinement
  on the live demo (https://sheetbase.dev): the assistant can do what a user can
  (with a coverage test that fails CI on an uncovered write), one list pattern and
  a shared `Table` with a CI guard, the review reading room and inbox, workspaces
  with a separate demo workspace, and editable record workflows (#789-#795).
  The PR list, not this file, is the record of what shipped.
- **Weakest points, ranked** by the 2 December weak-spot audit (before that day's fixes): `main` red on 5 of the last 6 pushes (a critical
  `cross-spawn` advisory and a flaky passkey journey) with nothing blocking
  merges on red; about 64 source files still compare against fixed status words
  and no test sweeps every record kind after a workflow change; regulated-lab
  claims (signatures, review) are not proven against custom workflows; first
  load on the demo is slow and the demo errors right after waking; Requests has
  no board; the SDKs expose the new workflow actions only as raw calls.
- **Backup restore: proved once, on the demo (2 December 2026, passed).** A restore drill on the live Railway
  database is recorded in [Railway restore drill](../operations/railway-restore-drill.md#results).
  It is re-runnable (`scripts/railway-restore-drill.mjs`). It does not close the
  gaps below: Railway volume backups are not scheduled, workspace backups
  default to the same database, and no off-host copy, RPO/RTO or alert delivery
  has been decided. For the Compose/VPS path, the populated Docker drill in
  [recovery](../operations/recovery.md) has still not been run on a real host.

## Programme status

| Programme | Current interpretation                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Roadmap 1 | Recorded complete; historical Core exits not independently recertified here.                                                                                                                                                                                                                                                                                                                                                                                                      |
| Roadmap 2 | Active scope recorded closed; GOV-02 remains deferred.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Roadmap 3 | September reconciliation records 50 merged implementation tasks plus institutional proposals/deferrals; known limits and workflow acceptance remain. ADR-0045 was subsequently accepted through DEC-04; ADR-0044 remains proposed.                                                                                                                                                                                                                                                |
| Roadmap 4 | All 85 active tasks done on `GWP/roadmap-4-shell` (SHELL-04 cancelled in favour of DEC-03). The 2 October audit baseline it grew from was 13 accepted decisions, four inherited completions with acceptance unverified, 52 partial, 16 not started and one superseded duplicate; each was reconciled against the current source rather than the audit text. Completion is task-level: it is not release acceptance, and the deferred visual and browser layers remain unverified. |
| Roadmap 5 | All 22 interface-closure tasks recorded implemented through PR #222. Programme acceptance remains outstanding; consult its programme map and current source, not the earlier proposed status. Unfinished Roadmap 4 requirements retain their original task owner. The unnumbered complete-scientific-workflows proposal is separate.                                                                                                                                              |

The [7 September reconciliation](history/2026-09-07-roadmap-reconciliation.md)
remains historical evidence for Roadmaps 1–3. This update audits Roadmap 4;
it does not re-run all earlier programme exits. Recorded completion, source
implementation, independent acceptance and deployment are different claims.

## Current closure scope (22 October audit)

The owner authorised one integrated PR for the following source-confirmed gaps,
not a new application rewrite. The audit baseline is
[`294bfbf`](https://github.com/sheetbase-labs/sheetbase-eln/commit/294bfbfb655a9dd329e00591bcee848425ffbbb4).
Existing task and subsystem contracts retain ownership.

1. Close access and evidence correctness first. Collaboration must obey current
   project and private-draft authority. DSET-01/SHEET-05 must preserve the
   analysed population, pinned snapshot and historical schema interpretation
   through Studio, notebook citation, freeze and reconstruction.
2. Close daily-work recovery. A requested repeat must reach bench readings;
   Inbox counts, filtering and navigation must not hide actionable work. Import
   must record worksheet choice and interpret units without silently relabelling
   numbers. Full-data analysis must not silently stop at the old 10,000-row cap.
3. Prove the existing governed and automation paths. Restore executable CI;
   exercise populated import, analysis, independent review and signing, real
   SDK requests and SQL/Python pipeline output. Repair webhook catch-up and
   concurrent retry ownership. Reuse existing models, materialisation and workers.
4. Repair repository-owned recovery and monitoring gates. Prove populated
   replacement recovery with request-role grants and object checksums. Require
   a fresh backup before migrations. Off-host storage (set in the app), key
   custody, failure and late-backup alerts and proposed RPO/RTO targets are now
   built and documented in [recovery](../operations/recovery.md); the off-site
   drill passed in a container on 2 December 2026. A fresh-host drill on the real
   VPS, and the operator's own sign-off of the targets, remain.

Local checks, hosted CI, scientist usability observation and deployment are
separate evidence. Do not turn a passing targeted test into programme acceptance.

### Local acceptance for this closure

The integrated branch implements the four groups above. The final local runs
use PostgreSQL 18, PostgREST 14.5, Node 22.23.2 and disposable test databases:

- `pnpm test --maxWorkers=4`: 6,197 passed, 11 skipped.
- `PIPELINE_ACCEPTANCE_PYTHON=/tmp/sheetbase-acceptance-python/bin/python pnpm test:db --maxWorkers=2`:
  1,867 passed across 251 files, including installed SDKs, real SQL/Python output,
  TLS SMTP credential enrolment, collaboration authority and populated recovery.
- `pnpm test:api`: 144 passed across 18 files, with per-file database and
  PostgREST isolation rather than destructive fixture cleanup.
- The complete scientific workflow in [testing.md](../development/testing.md)
  passes in Chromium. It imports 96 observations, saves and immediately cites
  the pinned analysis, submits, independently reviews and signs, then reloads
  the frozen notebook with n = 96 and mean = 48.5 unchanged.
- `pnpm exec playwright test --config playwright.signatures.config.ts --workers=1`:
  all three native signing, witness, signature-history and amendment tests pass.
  A temporary browser probe also verifies that a changed-revision response
  removes the prior statistics and displays the reload error. This probe injects
  the response fault; it is not a concurrent database-write acceptance test.
- `pnpm typecheck`, `pnpm lint`, `pnpm check` and `pnpm build` pass. Lint reports
  33 existing warnings and no errors. Fresh and warm `.agents/setup` runs pass.
- Studio UI follow-up: source selectors stay synchronised without dropping a
  saved snapshot pin. Compact controls and spaced axis fields were inspected
  at 1440px and 390px. The narrow toolbar now opens settings without covering
  Cite; Escape closes the drawer and restores focus. The full scientific
  workflow passes again after these changes. A local browser probe also checks
  that a data-service failure disables Run; this is fault-injected evidence.

Live analysis now refuses changed page revisions, schema metadata or exclusion
flags during loading instead of presenting a mixed population or stale result.
Submission integrity binds signatures to the exact frozen snapshot, without
rewriting historical evidence.

The browser proof also exposes a separate traversal gap: canonical imported
Datasets can appear as unavailable name-only record links in the notebook
Relationships and Lineage panels. The frozen analysis still reconstructs its
values and has an Open dataset link. Those panels currently resolve
`api.records`, not canonical `api.datasets`; closing that identity boundary
needs permission-preserving Dataset traversal, not a duplicate Dataset record.
The screenshot also retains existing low-contrast frozen content and clipped
sidebar text. This is not whole-application usability or visual acceptance.

## Dataset and Model workflow closure

The owner authorised one follow-up PR against
[`62919d6`](https://github.com/sheetbase-labs/sheetbase-eln/commit/62919d6803858b3e4ed822ebfc3d07c1a03954ca)
to close Dataset, Record Model, notebook reuse, and snapshot-integration defects.
Dataset Schemas still describe observation tables; Record Models still describe
scientific entities. Shared discovery must not merge those authorities.

The acceptance scope is draft approval isolation, pinned historical field
interpretation, lossless schema editing, explicit Dataset adoption, usable
notebook reuse, complete exports, and a scoped lossless Dataset Version transfer.
Unit metadata cannot relabel stored magnitudes. A version-pointer move cannot
convert units, backfill defaults, or validate changed field constraints. Such
semantic upgrades remain blocked until an explicit validated migration exists.

The [transfer contract and reconciliation client](../api/export-api.md#lossless-machine-snapshot-transfer)
provide complete, checksum-verified immutable snapshots for downstream loading.
They do not provide CDC, row deletion replay, a vendor-specific lakehouse loader,
or a managed replication service. Scheduling and destination retention remain
operator-owned. Existing connectors, capabilities, and pipeline provenance
remain the canonical integration mechanisms.

Combined local acceptance passed the full database suite (1,878 tests) and API
suite (150 tests), including the final migration chain. The scientific browser
journey preserved the imported snapshot pin, 96 observations, and mean/median
48.5 after independent review, signing, and reload. Separate browser checks
covered populated Dataset-to-Sheet creation and Sheet Definition extraction.
Record Model publication and migration semantics were exercised in database
tests, not through the browser approval flow.

Delivery remains a PR for review, not a merge or deployment. Local dependency
recovery uses cached public packages and source-built `sheetbase-components`
v0.6.0; registry artifact equivalence has not been established. This scope does
not authorise a production deployment or certify the earlier programme as
complete.

## Important boundaries

- **Whole-workflow acceptance:** unit and source evidence do not prove a complete
  populated scientific workflow, permission isolation or frozen reconstruction.
  At the audit baseline the visual registry maps 45 screens and leaves 81
  pending, including review/evidence states. Reconcile the adopted reference
  contract before claiming complete parity; it is not a zero-comparison harness.
- **REUSE-02:** run `34094029808` failed in the September baseline. That is dated
  evidence, not a current reproduced failure; the old component was retired.
  SHEET-04 still needs equivalent default-value and template-update acceptance.
- **Scientific source ownership:** Sheet source pins and Definition-backed
  materialization already exist. SHEET-05 owns composed-source analysis;
  extend the existing materialization RPC rather than creating another engine.
  Workspace Record Models and version approval also exist; model v1/v2 identity
  and historical reconstruction need acceptance, not a second model system.
- **Governance:** DEC-04/ADR-0045 is accepted. Signing step-up, expanded
  meanings and audit verification have implementations. Their existence is not
  identity-provider or production enrolment acceptance. ADR-0044 and wider
  organisational/institutional deployment work remain separately gated.
- **External acceptance:** existing Liveblocks tokens and sockets are not
  immediately revoked by the new grant checks. Hosted-provider behaviour,
  external SMTP delivery, OAuth/IdP, OCI pipeline isolation, SDK publication,
  off-host recovery and populated Docker/application recovery on a real host
  remain unproved (the Railway demo has its own recorded drill, see above).
  The local PostgreSQL replacement drill is not a fresh-host traffic-switch
  rehearsal. Operators still own target selection, key custody, retention,
  RPO/RTO and alert delivery. No deployment or production write is part of this PR.

## When taking a task

Read [agent context](agent/agent-context.md), [workflows](agent/workflows.md),
[PRODUCT.md](PRODUCT.md), [DESIGN.md](DESIGN.md), [ROADMAP.md](ROADMAP.md),
the relevant current task status, subsystem contracts and accepted ADRs.
Then inspect current source and tests; old baseline descriptions are historical.

## Maintenance

This file owns cross-roadmap priority. Roadmap 4's [NEXT](roadmap-4/NEXT.md)
retains its historical task status. [Roadmap 5](roadmap-5/README.md)
has no queue of its own: its [programme map](roadmap-5/PROGRAMME_MAP.md) is an
implementation status table, not an acceptance certificate. Other programme folders
retain scope and history;
Roadmap 1's local NEXT is historical. Record the implementation revision,
validation evidence, limits and explicit deferrals whenever status changes.
Do not equate a merged PR or a rendered screen with full acceptance.
