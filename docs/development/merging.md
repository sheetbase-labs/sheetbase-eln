# Getting a change merged

CI runs the quick checks on every push to a pull request: static checks, unit, database, API, SDK, sign-in and install jobs. The browser journeys (about 60% of a full run) run once, in the merge queue, on the commit that would land on main. A journey failing there ejects the pull request.

## Before pushing

- Finish and test locally, then push once. A push while CI runs replaces that run and throws away the minutes it used. Push again only for a real fix, and rebase only for a textual conflict.
- Changed a screen or a flow? Run `pnpm journeys:local`. It applies migrations, seeds the design workspace, builds the app, and runs the specs for what you changed plus a small smoke set. Name specs to run others: `pnpm journeys:local tests/browser/journeys/core-loop.test.ts`. `JOURNEYS_ALL=1` runs everything (about 35 minutes on four cores).
- It needs Postgres 18 with pgvector, PostgREST and the built `@sheetbase-labs` packages, as in `.agents/setup`.
- List the specs that ran in the PR body.

## Merging

When CI on the pull request is green and the work is verified, queue it:

```bash
gh api -X PUT repos/sheetbase-labs/sheetbase-eln/pulls/<n>/ccr/auto_merge -f merge_method=rebase
```

GitHub builds a temporary commit of main plus the pull requests ahead of it, runs CI (journeys included) on it, and merges with rebase when it passes. Several queued pull requests share one run. If the run fails, only the pull request that caused it is ejected; fix it, push once, and queue it again.

Main's own run is skipped when its file tree is identical to a queue commit that passed in full (`scripts/ci-already-tested.sh`). A commit that did not go through the queue runs everything.

## The ruleset

`.github/rulesets/main-queue.json` is the ruleset for `main`: a merge queue (rebase, groups of up to five, a three-minute wait to group) and the required checks below. To apply it: Settings, Rules, Rulesets, New ruleset, Import a ruleset, pick the file, Create. The bypass list is empty on purpose: the threads merge as an administrator, and an administrator on the list could merge past the queue. In an emergency, switch the ruleset to Disabled for a minute.

Required checks, all of which report in the queue: Scope, Static checks, Unit and component tests (1/4 to 4/4), Database contract tests (1/4 to 4/4), API acceptance, Python SDK, TypeScript SDK, Plugin SDK, Company sign-in (Keycloak), Install and upgrade rehearsal, Python plugin sandbox, Build and scientific workflow. Commit rules joins them once it reports in the queue.

GitHub counts a skipped required check as passed. Skips here are deliberate: docs-only changes skip the test jobs, and screen-only changes skip the server-side jobs (see the Scope job). "Build and scientific workflow" is the journeys result and fails if Scope itself failed, so a broken Scope cannot let a merge through. On a pull request it passes without running the journeys; in the queue it passes only if every journey passed.
