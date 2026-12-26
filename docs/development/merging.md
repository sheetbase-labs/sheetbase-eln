# Getting a change merged

A pull request run is the quick one: scope, static checks, unit tests, and the database, API, SDK and sign-in jobs only when the change touches their own files (migrations and `src/db` for the database and install jobs; `sdks`, `plugins`, `tests/api` and `src/routes/api` for the API and SDK jobs; `tests/sso` and `src/lib/auth*` for sign-in; workflow and package files for all). Everything else runs once in the merge queue, on the commit that would land on main: the full set, browser journeys included. A failure there ejects the pull request, and the run it used is lost, so run the suites for what you changed before queuing.

## Before pushing

- Finish and test locally, then push once. A push while CI runs replaces that run and throws away the minutes it used. Push again only for a real fix, and rebase only for a textual conflict.
- Before queuing, run `pnpm journeys:local`, whatever you changed. A queue failure costs a full run (about two hours of machine time) and the runs behind it: from 24 to 26 Dec, 53 of 99 merged pull requests had at least one, and most failed in a journey outside the changed area. If you touched shared code (`src/lib`, `src/db`, migrations, the shell), run `JOURNEYS_ALL=1 pnpm journeys:local` instead. It applies migrations, seeds the design workspace, builds the app, and runs the specs for what you changed plus a small smoke set. Name specs to run others: `pnpm journeys:local tests/browser/journeys/core-loop.test.ts`. `JOURNEYS_ALL=1` runs everything (about 35 minutes on four cores).
- Touched the database, migrations or server code under `src/lib` or `src/features`? Run `pnpm test:db`. Touched the API or an SDK? Run `pnpm test:api`. Their jobs do not run on the pull request, so the queue is the first place CI sees them.
- It needs Postgres 18 with pgvector, PostgREST and the built `@sheetbase-labs` packages, as in `.agents/setup`.
- List the specs that ran in the PR body.

## Merging

When CI on the pull request is green and the work is verified, queue it:

```bash
gh api -X PUT repos/sheetbase-labs/sheetbase-eln/pulls/<n>/ccr/auto_merge -f merge_method=rebase
```

GitHub builds a temporary commit of main plus the pull requests ahead of it, runs CI (journeys included) on it, and merges with rebase when it passes. Each queued pull request gets its own full run (GitHub does not combine queue runs). If a run fails, that pull request is ejected; fix it, push once, and queue it again.

To take a pull request out of the queue (for example while a fix it depends on lands first):

```bash
gh api -X DELETE repos/sheetbase-labs/sheetbase-eln/pulls/<n>/ccr/auto_merge
```

It answers `removed_from_merge_queue: true`. Queue it again with the call above.

Main's own run is skipped when its file tree is identical to a queue commit that passed in full (`scripts/ci-already-tested.sh`). A commit that did not go through the queue runs everything.

## The ruleset

`.github/rulesets/main-queue.json` is the ruleset for `main`: a merge queue (rebase, build concurrency of two (GitHub's "Build concurrency" box) because free runners run about 20 jobs and one run needs about 32, up to five merging together, a three-minute wait to group) and the required checks below. To apply it: Settings, Rules, Rulesets, New ruleset, Import a ruleset, pick the file, Create. The bypass list is empty on purpose: the threads merge as an administrator, and an administrator on the list could merge past the queue. In an emergency, switch the ruleset to Disabled for a minute.

Required checks, all of which report in the queue: Scope, Static checks, Unit and component tests (1/4 to 4/4), Database contract tests (1/4 to 4/4), API acceptance, Python SDK, TypeScript SDK, Plugin SDK, Company sign-in (Keycloak), Install and upgrade rehearsal, Python plugin sandbox, Build and scientific workflow. Commit rules joins them once it reports in the queue.

GitHub counts a skipped required check as passed. Skips here are deliberate: docs-only changes skip the test jobs, and screen-only changes skip the server-side jobs (see the Scope job). "Build and scientific workflow" is the journeys result and fails if Scope itself failed, so a broken Scope cannot let a merge through. On a pull request it passes without running the journeys; in the queue it passes only if every journey passed.

Skipped matrix jobs (Unit, Database) have twin jobs that report the same shard names as a quick success, so the required names always report. The gate (`scripts/ci-gate.sh`, "Build and scientific workflow") fails the queue and main runs if a job that must run was skipped; a pull request may skip the deep jobs. `src/lib/ci-gate.test.ts` and `src/lib/ci-required-checks.test.ts` pin these rules.
