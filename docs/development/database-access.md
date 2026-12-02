# Database access model

How roles, schemas and privileges divide the database, and how an HTTP
request's claims reach row-level-security policies. Settled by API-002; see
`docs/knowledge/decisions/0002-database-role-model.md`.

## Roles

| Role            | Login | Purpose                                                                                                                                                           |
| --------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `migrator`      | yes   | Owns the database and all schema objects. Runs migrations (Drizzle) and DDL. Never used by the app or PostgREST at request time.                                  |
| `authenticator` | yes   | The only credential PostgREST holds. Holds no table rights; can only `SET ROLE` to `anon` or `authenticated`.                                                     |
| `anon`          | no    | Unauthenticated requests. USAGE on `api`, nothing else by default.                                                                                                |
| `authenticated` | no    | Signed-in requests. Per-object grants in each migration.                                                                                                          |
| `service_role`  | no    | Narrowly controlled service operations (token exchange, workers). Per-object grants only.                                                                         |
| `sheetbase`     | yes   | Local bootstrap superuser, created by the postgres image. Used by compose health checks, the init script and test-database administration — never by the product. |

Passwords exist only in `.env.local` (see `.env.example`) and enter the
cluster through `docker/db/init/00-roles.sh` at volume initialisation.
Migrations contain no passwords.

## Schemas

- `api` — the only schema PostgREST exposes (`PGRST_DB_SCHEMAS=api`). Safe
  CRUD tables, read-only views and mutation RPCs live here.
- `internal` — everything PostgREST must never see: identity plumbing,
  credentials, audit and change tables. Only `migrator` and `service_role`
  may enter, and `service_role` only with per-object grants.
- `public` — empty. Broad defaults revoked; nothing user-owned may be
  created here.

Every workspace-owned table gets row-level security; RLS is the access-control
boundary, application checks only improve error messages (see `TODO.md`).

## Object conventions in `api`

Three shapes, chosen per capability:

1. **Safe CRUD tables** — ordinary tables with per-role `GRANT SELECT /
INSERT / UPDATE / DELETE` and RLS policies. Default choice.
2. **Read-only views** — for composite reads a client should not assemble
   itself. `GRANT SELECT` only, with `security_invoker = true` so the view
   runs with the caller's permissions.
3. **Mutation RPCs** — `security definer` functions under `/rpc/` for
   operations direct CRUD cannot keep consistent (multi-row transactions,
   bootstrap flows). Definer functions pin `SET search_path = ''`, qualify
   every object, and are granted `EXECUTE` per role explicitly.

A table that forgets its GRANTs fails closed: default privileges grant
nothing.

## How claims become session settings

PostgREST verifies the request JWT against `PGRST_JWT_SECRET`. Every claim
is then exposed to SQL as `request.jwt.claims`:

```sql
current_setting('request.jwt.claims', true)::jsonb ->> 'workspace_id'
```

The `role` claim chooses the PostgreSQL role PostgREST switches to (`anon`
or `authenticated`); any other claim (`sub`, `workspace_id`, session id) is
readable the same way inside RLS policies. AUTH-003 defines the exact claim
set; AUTH-004 writes the policies that consume them.

## Row-level security (AUTH-004)

Every workspace-owned table (`api.workspaces`, `api.workspace_memberships`,
`api.projects`) has RLS enabled. The request roles (`anon`, `authenticated`)
are not the table owner, so RLS is authoritative for every API path without
`FORCE`. The owner (`migrator`) bypasses RLS for migrations, seed and
bootstrap; the production bootstrap path runs as the `DATABASE_URL`
superuser. See decision record 0006.

Claim-reader helpers live in `api` (where `authenticated` has `USAGE`),
not `internal` — decision record 0002 closes `internal` to request roles,
and these helpers read only GUCs and `api.workspace_memberships`, never
`internal` data. They reuse `api.claim_probe` (AUTH-003) and are defensive:
missing, empty or malformed `request.jwt.claims` yield `NULL`, so every
policy comparison fails closed — zero rows, never an error that leaks
structure.

- `api.current_user_id()` → the `sub` claim, or `NULL`.
- `api.current_workspace_id()` → the `workspace_id` claim as uuid, or `NULL`.
- `api.is_workspace_member(workspace_id, role?)` → whether the caller is a
  member (or member with a given role) of the workspace. `SECURITY DEFINER`
  so it can read `api.workspace_memberships` without recursing through that
  table's RLS.

Policy model (per table):

| Table                   | SELECT | INSERT                      | UPDATE                         | DELETE         |
| ----------------------- | ------ | --------------------------- | ------------------------------ | -------------- |
| `workspaces`            | member | — (service op)              | owner                          | — (service op) |
| `workspace_memberships` | member | owner (own workspace only)  | owner (cannot move workspace)  | owner          |
| `projects`              | member | member (own workspace only) | member (cannot move workspace) | owner          |

Every `INSERT` and `UPDATE` `WITH CHECK` pins `workspace_id` (or `id` for
`workspaces`) to `api.current_workspace_id()`, so inserts cannot choose
another workspace and updates cannot move records between workspaces.
`anon` has no policies and no table grants, so it sees nothing.

`tests/db/workspace-rls.test.ts` proves read isolation, the insert/update/
delete boundaries, owner-only operations and the missing-claim and anon
failure paths using two workspaces and three users.

## Read batching

A page starts dozens of small reads at once (a record, its links, its project,
its signatures). The browser data client (`src/lib/data-client.ts`) holds reads
that start within a few milliseconds of each other and sends them as one
`POST /api/db-batch` (`src/lib/read-batch.ts`, `src/lib/postgrest-batch.ts`).
A read that waits alone is sent as the ordinary request it always was.

- Each read in a batch runs through `handleProxyRequest`, the same code as
  `/api/db/*`, with the same short-lived token for the signed-in person. Row-level
  security, rate limits, path checks and error shapes are unchanged; only the
  sign-in lookup is shared. A batch carries no API token: tokens use `/api/db`.
- Only reads batch: every table read, and the functions in
  `src/lib/batchable-reads.ts`, which must all be `STABLE`
  (`tests/db/batchable-reads.test.ts`). To batch another read function, add its
  name there. Never list a function that writes.
- `tests/browser/experiment-request-budget.test.ts` opens an experiment and
  fails when the page goes back to one request per read.

## Warm start for record pages

A record page makes the same reads every time, but only once its code has
loaded and its record has arrived, so they queue in waves.
`src/lib/route-warm-start.ts` watches the reads each kind of page makes (the
first six seconds after it opens), keeps the ones that name only the page's own
record, and starts them together the moment a person navigates to the same kind
of page, opens one beside another, or loads the app on one. It needs no wiring
in a page, so every record page (experiments, records, materials, instruments
and the rest) gets it.

- A started read is a primed read (`primeRead` in `data-client.ts`): the first
  reader gets the answer already in flight, an unused one is forgotten after
  10 s, and any write or live change empties them all, so it never shows rows
  from before a change the app knows about. It runs as the signed-in person
  like every other read.
- A read that names another record (the project, a linked record, a person) is
  left for the page, because it cannot be known before the record arrives.
- What is learned is kept in `localStorage` (`sheetbase.warm-start.v1`) and
  replaced on each visit, so a page that changes its reads is not replayed as it
  was. A page never opened before starts nothing.
- Pages sent from the head of the document: the inline script in
  `src/lib/early-reads.ts` sends the page's learned reads before any script
  file arrives, and sits ahead of the stylesheet links, which would otherwise
  hold it back until they loaded.
- A first visit has learned nothing, so the server writes the main pages' usual
  reads beside it (`src/lib/starter-reads.ts`, from `starter-reads.json`). They
  name the person and the lab by a mark, and leave out any read that names
  another record or a date. After a page changes its reads, run
  `node scripts/capture-starter-reads.mjs <app url>` against the demo data to
  refresh the file; a stale entry costs one wasted read, which the page drops.

## First vertical slice (API-004)

The `api.projects` table is the first PostgREST-exposed resource the
application uses:

- **Read:** `GET /api/db/projects?order=created_at.desc` — list ordered by
  recency. RLS scopes rows to the caller's workspace.
- **Create:** `POST /api/db/rpc/create_project` with `{ p_title }` — the
  server generates a stable per-workspace `key` (slugified title, with a
  numeric suffix on collision) and returns the created row. Direct INSERT
  is also permitted by RLS, but the RPC guarantees unique, well-formed keys
  without a client round-trip.
- **Update/delete:** direct CRUD through `/api/db/projects`, gated by the
  `projects_update` (member) and `projects_delete` (owner) RLS policies.

The browser reaches all of these through the same-origin `/api/db` boundary
via `src/lib/data-client.ts`; it never talks to PostgREST directly.
`tests/db/create-project-rpc.test.ts` is the contract proof.

## Notebook domain (ELN-002)

The notebook domain extends the workspace-owned surface with five tables
(migration `0008_powerful_celestials` for the schema, `0009_eln_notebook_domain`
for RLS, grants, triggers, integrity guards and the `create_record` RPC).
Decision record 0015 fixes the vocabulary.

| Table          | workspace_id | SELECT | INSERT                      | UPDATE                         | DELETE        |
| -------------- | ------------ | ------ | --------------------------- | ------------------------------ | ------------- |
| `folders`      | on row       | member | member (own workspace)      | member (cannot move workspace) | owner         |
| `records`      | on row       | member | member (own workspace)      | member (cannot move workspace) | owner         |
| `blocks`       | via record   | member | member (record not deleted) | member (record not deleted)    | member        |
| `record_links` | via source   | member | member (record not deleted) | member (record not deleted)    | member        |
| `revisions`    | via record   | member | member (record not deleted) | — (immutable)                  | — (immutable) |

`blocks`, `record_links` and `revisions` do not carry `workspace_id`; they
inherit it through their parent `record`, so the workspace root stays
authoritative without duplicating the column on every descendant row.

Integrity guards that RLS alone cannot express:

- `uq_blocks_record_order` — unique `(record_id, order)` prevents duplicate
  ordering positions at the DB. `order` is `real` so fractional indexing
  supports insert/move without rewriting every block; move/insert RPCs
  (ELN-003) rebalance when precision runs out.
- `assert_record_link_same_workspace` trigger — a `record_links` row whose
  `target_record_id` is set may not point at a record in a different
  workspace. RLS already prevents reading across workspaces; this prevents
  a writer from forging a link to an invisible target.
- `revisions` are append-only history: grants give `authenticated` and
  `api_client` `SELECT`/`INSERT` only, so UPDATE and DELETE fail closed at
  the privilege layer.

`api.create_record(p_project_id, p_kind, p_title, p_status, p_tags)` assigns
a stable, type-prefixed, project-scoped identifier (`EXP-`/`PRT-`/`RPT-`
`YYYY-NNNN`) server-side. It runs as `SECURITY INVOKER`; the `INSERT` inside
is still subject to `records_insert` RLS (defence in depth). Clients cannot
collide, pick poor identifiers, or guess another project's identifiers.

`tests/db/notebook-schema.test.ts` is the schema/RPC contract proof;
`tests/db/notebook-rls.test.ts` is the RLS isolation proof.

## Scientific tables (DATA-002)

`scientific_tables`, `scientific_columns`, and
`scientific_category_options` are read-only metadata resources. Controlled
`create_scientific_table`, `add_scientific_column`,
`update_scientific_column_display`, `convert_scientific_column`, and
`retire_scientific_column` RPCs own all physical DDL. Generated relations are
normal `api` resources with workspace-bound checks and RLS; request roles get
row reads/deletes and column-level writes only for managed literal fields.
Machine names are immutable database-generated `sheet_…` and `col_…` names;
labels never become SQL identifiers. Schema and row changes emit lightweight
events without scientific values. DATA-002 grants metadata, generated rows,
and management RPCs only to authenticated workspace members. `api_client`
scientific access and its explicit scopes are intentionally deferred to
DATA-003; the shared event transport already carries credential attribution for
future verified direct paths.

`api.add_scientific_column(uuid, integer, text, text, boolean, jsonb, jsonb,
jsonb, jsonb)` takes table id, expected schema version, label, logical type,
nullable, default, unit, validation, and ordered category options. Options are
strict `{ "id"?: uuid, "label": string }` objects and are rejected for every
non-category type. A required category added to a populated relation must have
both an explicit option UUID and a default selecting one of the supplied
options; option metadata, physical DDL, and backfill are one transaction.

Display/reorder, retirement, and conversion serialize on the owning table and
then column metadata row and reject stale schema versions after those locks.
Reorder addresses active columns only and emits all shifted stable column IDs.
Retirement and conversion are confirmation RPCs: an omitted confirmation hash
returns locked evidence (including literal/cast and formula-marker counts), and
execution requires the exact hash against freshly recomputed evidence.
Retirement revokes writes without dropping physical data. Conversion rejects
formula-owned columns, preserves generated-row identity/version/timestamps,
and currently supports integer to decimal plus unvalidated/default-free text
to integer, decimal, boolean, date, or timestamp.

## Formula results (CALC-004)

`formula_definitions` and `formula_dependencies` are read-only provenance
resources. `formula_results` is a security-invoker, RLS-protected view over the
internal revision-bound cache. It exposes `calculated_value` only when the
formula version and notebook `calculation_input_revision` match a completed
server calculation. Its `calculation_status` distinguishes `pending`, `current`,
`stale`, `failed`, and `unavailable`; structured current calculation errors use
`calculation_error_code`. Generated sheet resources never substitute these
derived values for literals. Browser members and external credentials with
`scientific:read` can query all three resources within their claimed workspace.
