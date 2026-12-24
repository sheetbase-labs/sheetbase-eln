# Working conventions

These conventions keep names predictable across PostgreSQL, PostgREST, the
application and tests. Follow them; the code, tests and this document are the
record.

## Directory boundaries

| Path              | Role                                                           | May import from     |
| ----------------- | -------------------------------------------------------------- | ------------------- |
| `src/`            | Production application. Only code here ships.                  | `src/` and packages |
| `docs/knowledge/` | Product, design, architecture, and decision authority.         | Never imported      |
| `docs/`           | Current implementation documentation and operational runbooks. | Never imported      |

The current design contracts are in [`docs/knowledge/DESIGN.md`](https://github.com/sheetbase-labs/sheetbase-eln/blob/main/docs/knowledge/DESIGN.md).

## Database object naming

- Tables: plural snake_case nouns (`workspaces`, `workspace_memberships`,
  `projects`). Join tables name both parents, parent first.
- Primary keys: `id`, `uuid` type, database-generated.
- Foreign keys: `<singular_parent>_id` (`workspace_id`), always with an
  explicit constraint and an index.
- Timestamps: `created_at`, `updated_at`, `archived_at`, `revoked_at` —
  `timestamptz`, database-generated defaults. Lifecycle moments get their own
  past-tense column; do not overload a single `status` timestamp.
- Stable public identifiers: a separate column (`key`, `slug` or type-prefixed
  id) where a record needs a human-facing or API-facing identity. Internal
  primary keys never appear in URLs or public API examples.
- Constraints and indexes: `chk_<table>_<meaning>`, `uq_<table>_<columns>`,
  `idx_<table>_<columns>`, `fk_<table>_<column>`.
- RLS policies: `<table>_<action>_policy` where action is
  `select|insert|update|delete` plus a qualifier when needed
  (`projects_select_member_policy`).
- Schemas: `api` for the PostgREST-exposed surface, `internal` for everything
  PostgREST must never see. Nothing user-owned lives in `public`.
- Exception: Better Auth core tables in `internal` keep Better Auth's quoted
  camelCase column names, because those tables implement Better Auth's
  contract, not Sheetbase domain naming. The
  exception never spreads to domain tables.

## REST resource naming

PostgREST exposes tables and views by name, so resource names follow the
database rules above:

- Safe-CRUD resources are plural snake_case nouns under `/projects`,
  `/workspace_memberships` etc., matching the exposed `api` schema object.
- Read-only composite views are named for what the reader gets
  (`project_summaries`), not for their join structure.
- Mutation RPCs live under `/rpc/<verb>_<noun>` (`/rpc/create_project`,
  `/rpc/move_block`) and are used only when direct CRUD cannot keep the
  required integrity.
- Field names are stable once published. Rename by adding the new name and
  retiring the old one in a later change, never by silent aliasing.

## Domain identifier naming

- Every user-visible record type has a stable, type-scoped public identifier
  separate from its database primary key.
- Identifiers are lowercase, URL-safe and, where humans read them aloud,
  pronounceable or at least short (`proj_…`-style prefixes are acceptable when
  the type list stays small and documented).
- Identifiers are immutable. Display titles change freely; identifiers do not.

## Event type naming

Change and audit events use `<domain>.<entity>.<past_tense_verb>`:

- `project.created`, `project.archived`
- `notebook.block_inserted`, `notebook.block_moved`, `notebook.block_updated`
- `review.submitted`, `review.signature_recorded`

The entity segment uses the singular domain noun. New event types are added,
never renamed: consumers may be replaying history.

## TanStack Table vs the Sheetbase grid

Both are in the stack deliberately. Choose per surface, not per preference.

- **TanStack Table** is the default for tables: registries, queues, review
  inboxes, search results and any read-oriented operational view. It stays
  headless under Sheetbase styling and supports server-side pagination,
  filtering and sorting.
- **`@sheetbase-labs/sheetbase-table`** (behind `SheetbaseTableGrid`) is only
  for spreadsheet-like scientific editing: sheet blocks, dataset edit modes and
  plate-adjacent entry where cell-range selection, fill handles, paste matrices
  and in-cell editors are the actual task. Callers use the neutral
  `SheetbaseGridProps` contract (see `sheetbase-table.md`), never the engine's
  own props.
- If a surface only needs row selection, sorting and an inspector, it is
  TanStack Table. If you are reaching for the spreadsheet engine to get a nicer
  looking read-only grid, stop and use TanStack Table.

## Saves that show at once

Screens moved onto `src/lib/instant/` show a change the moment someone acts
and save it behind. It is the only code that imports TanStack DB. TanStack
Query still fetches; `useInstantRow` and `useInstantRows` copy fetched rows into
one store per kind of record, and the screen draws from that store.

- Define the kind once with `defineInstantEntity` (key and version field), and
  each action with `useInstantSave`: the change to show, the server call, how
  to describe a refusal and what to refetch.
- A refused save is taken back and the reason shown. Reopen the dialog with
  what was typed (`onFailed`) so nothing is lost.
- Send the version the person saw. The path queues saves to the same record
  and sends later ones with the version the earlier save returned.
- Signing, approving and sample release still wait for the server.
- Keep instant code in lazily loaded `-*-page` files and `-*` modules. A route
  file that imports it puts TanStack DB in every first visit.
- Give the entity `live` keys: the queries to refetch when someone else
  changes its rows. They register in `src/lib/live-keys.ts`, so the live
  events coordinator needs no edit per screen.
- Records share one store, `recordEntity` in
  `src/components/models/record-instant.ts` (the `RecordModelRecord` rows that
  record pages and record-model lists fetch), with `recordGuess` for each
  change and `recordWriteSchema` / `recordFromWrite` for the row a record
  write returns. Use it rather than a second record store.

## Formatting and linting

`bun fmt` (Prettier-compatible, reading `prettier.config.js`) owns formatting;
Prettier itself still formats a few generated files. Type-aware Oxlint, the generic anti-slop rules and
React Doctor check code quality. `pnpm lint` runs both strict code checks and
fails on warnings or errors. `pnpm format` applies `bun fmt` and safe Oxlint
fixes. `pnpm check` verifies formatting in CI and in `pnpm validate`.
Do not hand-tune formatting that Prettier will revert. See
`tools/oxlint/README.md` for rule coverage, scan scope and diagnostic commands.
That file sits outside this manual's content root, so it is named rather than
linked here.
