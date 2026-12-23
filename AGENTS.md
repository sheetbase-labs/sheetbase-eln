# Sheetbase ELN

TypeScript app with PostgreSQL/PostgREST and a TanStack Start frontend.

Run `pnpm validate` before finishing. Do not commit generated files.

## UI: shared pieces only

Before writing any screen, find the piece in `docs/ui-components.md`. If it falls short, extend it in its own file. Never copy its classes, padding or layout into a page.

`node scripts/check-ui.mjs <files>` names the piece to use; it runs after every edit and on commit. Never add an entry to `src/lib/ui-exceptions.json`: ask the person.
