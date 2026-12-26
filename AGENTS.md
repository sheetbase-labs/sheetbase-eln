# Sheetbase ELN

TypeScript app with PostgreSQL/PostgREST and a TanStack Start frontend.

Run `pnpm validate` before finishing. Do not commit generated files.

## UI: shared pieces only

Before writing any screen, find the piece in `docs/ui-components.md`. If it falls short, extend it in its own file. Never copy its classes, padding or layout into a page.

`node scripts/check-ui.mjs <files>` names the piece to use; it runs after every edit and on commit. Never add an entry to `src/lib/ui-exceptions.json`: ask the person.

## Merging

Push once; don't push while CI runs unless it's a real fix; rebase only for a conflict. Before queuing run `pnpm journeys:local`, list its specs in the PR body (JOURNEYS_ALL=1 for src/lib or src/db). A PR run is static and unit only (database, API, SDK jobs when their files change); server change? run `pnpm test:db` and `pnpm test:api` first. Journeys and the rest run once in the merge queue; queue green PRs per `docs/development/merging.md`.
