# Pipelines

Versioned automation across the ELN. A Pipeline has a workspace identity and
immutable published versions. A run pins its definition, parameters, Dataset
Version inputs (when used), and Python runtime. Analysis, Dataset output and ELN
actions are optional; an action-only workflow needs no Dataset.

```text
Manual / scheduled / ELN event / authenticated webhook
                         │
                  Published version
                         │
           Optional SQL / Python analysis steps
                         │
               Optional Dataset output
                         │
                 Governed ELN actions
                         │
          Commit results + signed webhook outbox
                         │
               Delivery with retry/replay
```

This extends the deterministic pipeline model with Python and ELN pipeline actions.

## Concepts

| Concept                  | Table                              | Notes                                                            |
| ------------------------ | ---------------------------------- | ---------------------------------------------------------------- |
| Definition               | `api.pipeline_definitions`         | Stable `key` (immutable), name, description, lifecycle, revision |
| Version                  | `api.pipeline_definition_versions` | Append-only `configuration` JSONB; draft → published → retired   |
| Run                      | `api.pipeline_runs`                | Pins version + parameters + input versions; digest idempotency   |
| Run log                  | `api.pipeline_run_logs`            | Append-only stage/error log per run                              |
| Run output               | `api.pipeline_run_outputs`         | Normalized provenance: which Dataset Version a run produced      |
| Schedule / event trigger | `api.pipeline_schedules`           | interval / daily / cron / catalogue events                       |

## Publishing needs an approval

Only a published version runs. A person who can manage pipelines asks for a
draft to be published with `api.request_pipeline_publish(workspace, version,
reason)`, which is an `api.approval_requests` row of kind
`pipeline_definition_version` that names admins and owners as approvers. The
draft is then locked (`update_pipeline_definition_version_draft` answers
`SB085`) until the request is decided:

- **Approve** (`approve_approval_request`, an admin or owner, in the app)
  publishes the exact revision that was asked for, through
  `internal.publish_pipeline_definition_version`, in the same transaction. The
  version is published for the person who asked; the approver is on the request.
- **Return** (`return_approval_request`) unlocks the draft with the approver's
  reason; **withdraw** (`withdraw_approval_request`, the asker) does the same.
- A second person decides. Where the asker is the only admin or owner, the
  request does not require independence, so a one-person lab can still publish.

There is no direct publish. Approving is never offered to tokens, MCP, the
assistant or pipeline steps (it is attestation), so nothing publishes itself.
The **Activity** tab (`/pipelines/$pipelineId/activity`) shows the open request
with the text diff of the draft against the published version
(`src/lib/pipelines/version-diff.ts`), the approve and return actions, and the
history of drafts, requests, decisions and publishing
(`src/components/pipelines/activity/`).

## Configuration format (v2)

A version is one ordered list of typed steps. Data steps make rows; an ask step
pauses for a person; action and notify steps act on the result.

```jsonc
{
  "configVersion": 2,
  "mode": "standard", // "simple", "standard" or "advanced"
  "description": "Scale measurement values",
  "parameters": [
    { "name": "factor", "type": "decimal", "required": true },
    { "name": "note", "type": "text", "required": false, "default": "scaled" },
  ],
  "inputs": [
    // the dataset it usually reads; a run takes its newest snapshot
    { "name": "measurements", "required": true, "datasetId": "<uuid>" },
  ],
  "steps": [
    {
      "name": "analysis",
      "kind": "sql",
      "statement": "SELECT batch, value, value * {{factor}} AS scaled FROM measurements",
    },
    {
      "name": "flag_high",
      "kind": "sql",
      "statement": "SELECT * FROM previous WHERE scaled > 100",
      "onlyIfRows": true, // skipped when the step before gave no rows
      "note": "Only the high readings go on.",
    },
    {
      "name": "check_high",
      "kind": "ask",
      "ask": {
        "question": "Are these readings right?",
        "fields": [{ "key": "ok", "label": "OK?", "type": "boolean" }],
        "askedUserIds": ["<user id>"],
      },
    },
    {
      "name": "tell_team",
      "kind": "notify",
      "notify": { "subscriptionId": "<uuid>" },
    },
  ],
  "output": {
    "mode": "create", // or "append" / "none"
    "schemaVersionId": "<uuid>", // required for create
    "datasetId": "<uuid>", // required for append
    "datasetName": "Scaled measurements", // required for create
    "datasetLabel": "pipeline output",
    "fieldMapping": null, // optional result-column → field-slug map
  },
}
```

Step kinds (`internal.pipeline_step_kinds` lists them, with what each runs as):

| Kind                                                  | Settings key            | What it does                                                                                                                                              |
| ----------------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `filter`, `join`, `calculate`, `check_ranges`, `flag` | `form`, `statement`     | A no-code step: the settings a person picked (`form`) and the one `SELECT` they write (`statement`). The statement is what runs; each kind runs as `sql`  |
| `sql`                                                 | `statement`             | One `SELECT`; reads the step before as `previous`                                                                                                         |
| `python`                                              | `statement`, `contract` | `transform(inputs, parameters)`; reads the step before as `inputs["previous"]`                                                                            |
| `plugin`                                              | `plugin`                | A `pipeline-steps` item of an installed plugin                                                                                                            |
| `ask`                                                 | `ask`                   | Pauses the run and shows the rows so far to the people asked; they pass on unchanged when it goes on. `question` is what they read; `fields` may be empty |
| `action`                                              | `action`                | An ELN action (`operation`, `arguments`, `mode`, `forEach`), run after the output is written                                                              |
| `notify`                                              | `notify`                | A webhook or channel notification (`subscriptionId`, `payload`), run after the output is written                                                          |

No-code forms, by kind. `filter`: `{ match: "all"|"any", conditions: [{ column, op, value?, text? }] }`
keeps the rows that meet them. `join`: `{ with, type: "inner"|"left", keys: [{ left, right }], bring: [column] }`
joins `previous` with a declared input and brings in the named columns.
`calculate`: `{ column, terms: [{ op?, column?, number? }], places: number|null, unit? }` adds one
column from a left-to-right formula (a division by zero gives an empty value).
`check_ranges`: `{ ranges: [{ column, min?, max? }], keep: "all"|"outside" }` adds `out_of_range`
(the columns outside their range, or empty) and passes on every row or only those outside. `flag`:
`{ column, match, conditions }` adds a yes/no column. The editor shows the `statement` read-only
beside the form; Edit as SQL… turns the step into a `sql` step with the same statement, one way. The
shared validator refuses a step whose `statement` is not the SQL its `form` writes; the database
checks only the statement, which is what runs.

Each step has a lowercase `name` (unique in the version), an optional `note`
(up to 500 characters) and only its own kind's settings key. `onlyIfRows` is
for data steps. A version holds at most 50 steps. Action and notify steps run
in list order once the output is written, and `previous` in their references is
the rows of the last data step before them. The output takes the rows of the
last data step that ran. `mode` is a label for the editor the version is made
in; it does not change how the version runs.

Version 1 configurations (one `transform`, up to nine `steps`, and separate
`actions` and `notifications` lists) were converted by the
`pipeline_steps_v2` migration: the transform became the `analysis` step, a step
that paused became a data step named `<name>_shown` followed by an ask step
with the original name, and actions and notifications became steps at the end.
The database refuses any other format.

Rules:

- **Parameters** are typed (`text`, `integer`, `decimal`, `boolean`, `date`,
  `timestamp`), referenced in the transform as `{{name}}` placeholders and
  substituted as safe SQL literals. Required parameters have no default. A
  start that leaves a parameter out (a schedule, an event, the API) runs with
  its default.
- **Inputs** name the temp tables the transform reads. Each input is pinned
  to an immutable Dataset Version at run start (not a live Dataset), so the
  run is reproducible.
- **Each SQL step is one `SELECT`** (optionally with a
  leading `WITH`). Comments, semicolons, dollar-quoting, schema-qualified
  names, `pg_*`/`lo_*` functions and DDL/DML keywords are rejected.
- **Output columns** must match the output Schema's field slugs (stable,
  immutable within a Schema Version), or be mapped explicitly with
  `fieldMapping`. Every non-nullable field must be produced; extra columns
  are rejected rather than silently dropped. Multi-valued fields expose
  their first value in v1 transforms.
- **A `create` output makes its Dataset once.** The first run creates the
  Dataset; later runs of the same pipeline add their rows to it and snapshot a
  new Dataset Version (like `append`, so re-running the same data repeats rows;
  replace and upsert are not offered yet). The
  executor finds it by the pipeline's earlier `pipeline_run_outputs`, matching
  schema version and name, under a lock on the definition. Changing the schema
  version or the dataset name in a new version starts a new Dataset.
- **Schema versions are `draft`, `active` or `retired`.** A create output builds
  from an `active` one.

## Python, action and webhook configuration

A data step receives the preceding result as `previous`: a table in SQL, or
`inputs["previous"]` in Python. Original input aliases remain available.
`previous` is reserved for the preceding result. Zero Dataset inputs are valid.
The first data step's `previous` is the first input, which is how a no-code step
can come first. Columns keep their types from one step to the next, so a number
stays a number, also when a step gives no rows.
When nobody answers an ask step in time, `noAnswer` decides: `reask` (the
default) gives the same people the same time once more and reminds them, then
stops the run; `fail` fails it; `apply` goes on as if confirmed.
An input's rows carry `_sb_row_id` and `_sb_row_revision`, which actions use to
find the row; they are left out of saved datasets, previews and the rows a person
is asked about.

A step can also be run by a plugin: `{ name, kind: "plugin",
plugin: { operation, arguments } }`, where `operation` is a `pipeline-steps` item
of an installed plugin (`plugin.<key>.<id>`). It sits anywhere in the chain. Each
table the plugin declares is bound with `{ "$ref": "previous" }` (the step before),
`{ "$ref": "inputs.<name>" }` (a declared input) or `{ "$ref": "steps.<name>" }`
(any earlier step by name); a setting is a plain
value or `{ "$ref": "parameters.<name>" }`. A table left out is `previous`. The
table the plugin gives back is the next step's `previous`. It runs in the same
isolated runner as every plugin call, as the person who started the run, and
cannot carry a data contract. An ask step after it shows the person the plugin's table, and once they confirm it the steps after it read it as `previous`. If the plugin is
removed, switched off, or the name is not a table-making step, the run stops at
that step with a plain message and writes nothing.

Python defines `transform(inputs, parameters)` and returns row dictionaries or a
pandas DataFrame. Any Python step requires `pythonRuntime` to contain the exact
`repository@sha256:...` runtime image. The editor discovers availability from
`GET /api/pipelines/runtime`; an unavailable or mismatched pin fails closed.
See the [Python runtime runbook](../operations/pipeline-python.md).

### Python step editor, contract and test-run

A Python step is edited with a starter that shows the `transform` signature,
inline checks (a missing `transform`, imports of packages the step does not
declare) and a **Packages** section. `pythonRequirements` pins packages as
`name==version`. Nothing is installed while a pipeline runs: the runner checks
the pinned image provides exactly those versions and refuses the run
otherwise. `GET /api/pipelines/runtime` reports the interpreter and packages the
image has, which the editor offers as choices.

Each Python step may declare a `contract`: the columns it reads from each input
and the DataFrame it returns (`text`, `integer`, `decimal`, `boolean`, `date`,
`timestamp`, `json`, with `nullable` and `additionalColumns`). The worker checks
inputs before the code runs and outputs after, naming the first few offenders.

**Test run** (`POST /api/pipelines/python-test`, writers only, rate limited)
runs the unsaved code on pasted or uploaded sample rows in the same isolated
container. Nothing is stored. The reply carries the rows, inferred columns,
printed output, the environment and, on failure, the message and line. A real
run records the same `logs`, `environment` and `line` in its log entry, shown in
the run view.

`output.mode: "none"` skips Dataset creation and snapshotting. Up to twenty
`action` steps each hold one `{ operation, arguments }` ELN action, named by the
step. The
catalogue in `src/lib/pipelines/actions.ts` supplies labels, argument contracts
and fixed canonical RPC names. For example:

```json
{
  "name": "project",
  "kind": "action",
  "action": {
    "operation": "create_project",
    "arguments": { "p_title": { "$ref": "parameters.study_name" } }
  }
}
```

Explicit references preserve value types: `parameters.name`, `previous.0.value`,
`output.datasetId` and `actions.project.id`. Ordinary strings remain literal.
Unknown operations, editable server-owned arguments, unresolved references and
invalid values fail closed. Revision-bearing operations require the expected
revision rather than silently overwriting current state. The catalogue covers
project creation, model records, record properties/lifecycle/links, sample
custody, reagent movement and Dataset commit/snapshot/lifecycle. Review
confirmation, signatures and attestation are not autonomous actions.

Up to ten `notify` steps each hold one `{ subscriptionId, payload? }`. The
existing active webhook subscription owns its destination and signing secret.
The optional JSON payload supports the same references and is delivered as
`data`; omitting it sends only run/output metadata. Payloads are limited to
64 KiB. The envelope has `schemaVersion: "1"`, `eventType:
"pipeline.run.completed"`, stable `eventId`, workspace/run/version ids and
`result` metadata. It is inserted in the existing delivery outbox in the same
transaction as the ELN changes. The delivery engine supplies signing, retries,
rate limits and replay. Receivers must deduplicate by `X-Sheetbase-Event-Id`.

## Execution boundary (AUTO-02)

SQL steps run server-side (`src/lib/pipeline-execute.server.ts`), but the
untrusted statement never touches the connection that holds the run's
authority. It runs on its own connection that logs in as **`pipeline_sandbox`**
(`src/lib/pipeline-sandbox.server.ts`, `PIPELINE_SANDBOX_DATABASE_URL`):

- no table or schema grants and no role memberships, so there is no role to
  reset to: `set_config('role', ...)` or `RESET ROLE` lands on the same
  unprivileged login and `SET ROLE authenticated` is refused,
- not a superuser, no `CREATEROLE`/`CREATEDB`/`BYPASSRLS`, a connection limit,
  and a `temp_file_limit` that only a superuser can change,
- a `search_path` pinned to the session temp schema and a 60s
  `statement_timeout`. A statement can raise its own timeout, so a watchdog on
  the orchestration side terminates the sandbox backend if a statement outlives
  its budget,
- a 100,000-row result cap.

Input Dataset Versions are materialized into temp tables by the trusted
application connection and copied **by value** (as JSON text, so wide integers
and numerics keep their precision) into the sandbox session, which is discarded
when the run's steps finish. The static statement checks are authoring feedback
and defence in depth, not the boundary: a quoted schema name such as
`"api"."workspaces"` passes them and is stopped by PostgreSQL. A deployment
without `PIPELINE_SANDBOX_DATABASE_URL` fails SQL steps closed. Outputs are
written with the run actor's JWT claims through the **same governed RPCs the
browser uses** — `commit_dataset_row_batch` then `snapshot_dataset` — never
through a second writer.

## Run lifecycle

1. **Start** — `api.start_pipeline_run` (workspace writer; only published
   versions run). The **canonical run identity is computed server-side** —
   sha-256 over (definition version, canonical parameters, canonical input
   Dataset Versions) — never supplied by the caller, so replay, concurrency
   and retry decisions are authoritative. Manual runs dedupe by this digest:
   a prior success replays for data-only requests. Deliberate UI invocations with ELN actions or webhooks carry a fresh `manual:<uuid>` identity, retained for network retries within that invocation. A concurrent duplicate conflicts (`SB044`), a
   failed attempt requires an explicit `retry_of_run_id` (`SB045`; the app
   names it itself when a person presses Run now again), and
   abandoned running attempts are reconciled after a fixed staleness
   threshold. Scheduled/event runs instead carry a **stable trigger
   occurrence identity** (`sched:<id>:<due_at>` / `evt:<change_event_id>:<schedule_id>`)
   and dedupe by occurrence: one running + one succeeded run per occurrence,
   and a crashed occurrence (started but never executed) is reconciled by the
   sweep and retried as a linked attempt.
2. **Queue and execute** — every started run is queued in the same
   transaction that created it (see [Execution queue](#execution-queue)).
   `POST /api/pipelines/execute` only makes sure the run is queued and answers
   `202`; a worker executes it and completes or fails the run. Cancellation is
   honoured at the next safe point (`cancel_pipeline_run`); in-flight execution
   finishes. Only the run actor can finalize a run; the executor re-stamps the
   run actor's identity after the transform (so the output phase never inherits
   claims the transform chose) and performs the output Dataset creation through
   the **canonical RLS-gated writer path** (`authenticated` role,
   `datasets_insert_writer` policy) — never a privileged second writer. A
   driver-level query timeout backs up the statement timeout.
3. **Record** — succeeded runs carry named action results, queued webhook delivery
   ids, `rowCount`, optional output Dataset/Version ids
   and the output label in `result`; outputs are also normalized in
   `pipeline_run_outputs` for reverse lookup from Dataset pages. `result` also
   holds `resultPreview` (the first 50 rows and 40 columns, cells cut at 200
   characters), so a pipeline with no Dataset output still shows what it
   computed. A SQL step that names a missing table or column fails with the
   tables and column keys available to it.

## Try draft

`POST /api/pipelines/try-draft` runs the configuration open in the Steps editor,
saved or not, against Dataset Versions chosen for that try, and answers with a
preview of the result (`PipelineTrialWire`). It exists so a mistake in the SQL
costs nothing: no version has to be saved or published to see what a statement
does.

It uses the run engine, not a copy of it: the same membership check (workspace
writers; viewers get `403`), the same configuration and run-request validation,
the same materialised inputs, the same sandbox login, statement timeout and row
and cell limits, and the same missing-column hint. It differs only in what it
leaves out. The work happens in one transaction that is always rolled back, and
no run row exists, so there is no run, no log row, no output Dataset, no action,
no notification, no manifest and no Python artefact. A step that waits for a
person is not paused: the try stops there and shows what that step proposed.
Because nothing is queued and nobody follows it afterwards, it executes inside
the request (the person is waiting for the answer) and is rate limited per
person (30 a minute). The endpoint takes `{ workspaceId, configuration,
inputVersions, parameters }`.

## Execution queue

Nothing executes inside an HTTP request or a sweep. `internal.pipeline_run_jobs`
holds one job per started run; a trigger on `api.pipeline_runs` inserts it in the
same transaction, so a run cannot exist without something that will execute it
(a closed tab or a restart no longer orphans a run). A decision on a waiting run
becomes a `resume` job, after the route has checked the decision.

- **Claiming.** Workers (`src/lib/pipeline-queue.server.ts`, started with the
  server) take the oldest ready job with `FOR UPDATE SKIP LOCKED` under a
  120s lease that a heartbeat renews. Any number of workers, on any number of
  replicas, can run at once and never take the same job.
- **Failure.** A worker that dies stops heartbeating; its lease expires and
  another worker re-claims the job. Errors that leave the run `running` retry
  with backoff (10s, 40s, 90s), and after three attempts the job is abandoned and
  the run is failed (`worker_lost` or `job_failed`) instead of staying `running`.
- **Staleness.** A run whose job is queued (for under an hour) or leased is not
  stale however old it is, so the 900s reconciliation no longer fails a run
  that is merely waiting its turn.
- **One run per pipeline at a time.** Each run's transaction takes an advisory
  lock on its pipeline, so a second run of the same pipeline waits; runs of
  other pipelines go ahead. Run logs are held in memory until the output phase,
  which takes a workspace advisory lock (waiting up to 20 s) before it writes,
  because two output phases in one workspace would deadlock on the workspace
  row when display ids are given out. A worker that finds the pipeline or the
  workspace busy rolls the transaction back and defers the job without spending
  an attempt.
- **Following a run.** `GET /api/pipelines/execute?runId=` returns the run and
  its queue state (`queued`, `claimed`, `done`, `dead`); `api.get_pipeline_run_job`
  does the same over PostgREST. Queued runs keep the run status `running`.
- **Operating it.** `SHEETBASE_PIPELINE_WORKER=false` keeps a replica from
  working the queue; `PIPELINE_WORKER_CONCURRENCY` (default 2, max 8) sets how
  many jobs a worker runs at once. See
  [Pipeline execution operations](../operations/pipeline-execution.md).

Resumed runs and expiry-applied proposals re-enter the same executor, which is
idempotent for settled runs, so a re-claimed job is safe.

## Run manifests

A succeeded run writes `api.pipeline_run_manifests` in the transaction that
completes it (`src/lib/pipeline-manifest.server.ts`): the pinned definition
version with a digest of its configuration, each input Dataset Version with a
digest of the exact rows the transform saw, the parameters, the steps (statement
digests), recorded decisions, and the output Dataset Version with an
order-independent digest of the rows written. The manifest is hashed (SHA-256
over canonical JSON), signed with the Ed25519 key in
`PIPELINE_MANIFEST_SIGNING_KEY` when one is set, and **chained** to the
workspace's previous manifest. The table is immutable (update, delete and
truncate are refused) and readable by the workspace.

`GET /api/pipelines/manifest?runId=` returns the manifest, the public key and the
server's own verification; `node scripts/verify-pipeline-manifest.mjs` re-checks
the digest, signature and chain link from a saved response alone.

A manifest covers inputs, definition and outputs. It does not capture effects:
actions and webhooks are recorded by name, and a replay reproduces inputs, not
side effects. Failed and cancelled runs have no manifest.

## Trigger reliability

- **Duplicate sweeps** never double-start the same occurrence (one running +
  one succeeded run per `trigger_occurrence_id`).
- **Crash recovery** (scheduled and event runs): a run started but never
  executed stays `running` for at most the 900s staleness threshold. Runs
  link back to their `schedule_id`; the next sweep fails any stale running
  run for that schedule with `stale_run_reconciled` and starts a linked
  retry of the **same** `trigger_occurrence_id` **and the same pinned
  Pipeline Definition Version** (using the crashed run's own stored version,
  inputs and parameters) — independent of the schedule's current
  `next_run_at` or event cursor. A crashed occurrence is therefore
  recovered reproducibly, never silently skipped or silently upgraded to a
  newer version; only genuinely NEW occurrences resolve the latest published
  version. The event cursor does not move backwards.
- **Event delivery is at-least-once, not silently lossy**: the per-workspace
  `change_events` sequence cursor advances when a run starts; if that run's
  execution crashes, the sweep recovers it by its `evt:<event_id>:<schedule_id>` identity, so
  every pipeline that listens to an event runs once for it.
  A failed run _start_ keeps the cursor in place, records the failure in
  `api.pipeline_trigger_failures`, and is retried on the next sweep; after
  the retry budget it is explicitly **abandoned** (visible in the failures
  table) and the cursor advances.

## Triggers

- **Manual** — from the Pipeline definition page (Run/Retry buttons) or from
  a Dataset's Pipelines tab.
- **Schedule** — four kinds: `interval` (every N minutes), `daily` (HH:MM),
  `cron` (five fields: minute, hour, day of month, month, day of week; 0 and 7
  are Sunday; when both day fields are restricted either may match) and
  `event`. The form's weekday, weekly and monthly presets are stored as `cron`.
  Clock-time kinds run on an **explicit IANA time zone** (default UTC — never
  the server's zone), so 09:00 stays 09:00 across daylight-saving changes; the
  form starts on the person's own zone and previews the next three runs.
  Schedules run the **latest published version**. Evaluated by the server
  sweep (`pipeline-scheduler.server.ts`) every 60s; schedule rows are locked
  only for the start decision so a long run never blocks the next tick. The
  cron maths lives twice, in `src/lib/pipeline-cron.ts` and
  `api.pipeline_cron_next`, and `tests/db/pipeline-scheduling.test.ts` holds
  them to the same answers.
- **Input bindings** — `spec.inputs` says how each pipeline input picks its
  Dataset Version, per input:
  - `pinned` — one exact version, every run (what `inputVersions` always did;
    still read, and `inputs` wins where both name an input);
  - `latest` — the Dataset's newest version when the run starts;
  - `incremental` — as `latest`, but the run only happens when the Dataset has
    a version newer than the last one this trigger ran on. The watermark is
    `pipeline_schedules.input_watermarks`, moved when the run starts (a failed
    run is retried on the same inputs, not skipped). With several incremental
    inputs, a run happens when any has new data. Not offered on event triggers,
    which already run only on new data.
    The form defaults new triggers to `latest`: pinning is the opt-in.
- **Missed runs** — `spec.missedRunPolicy`: `run_once` (default; catch up with
  one run when a late sweep finds a tick overdue) or `skip` (a tick more than
  5 minutes late is dropped and the schedule carries on from now). For event
  triggers the same setting decides what resuming a paused trigger does with
  events that arrived meanwhile: process them, or ignore them. Pausing never
  builds a backlog of timed runs; a resumed timed trigger carries on from now.
  A new tick is also skipped while a run this trigger started earlier is still
  working.
- **Activity** — everything a trigger declines to do is written to
  `api.pipeline_schedule_activity` (`skipped_missed`, `skipped_unchanged`,
  `skipped_overlap`, `skipped_no_version`, `input_unresolved`, `start_failed`)
  and shown in the trigger's History beside the runs it started
  (`pipeline_runs.schedule_id`). A skip that repeats every tick updates one
  row and counts, rather than writing a row a minute.
- **Where runs go** — the sweep starts each run through
  `api.start_pipeline_run` and hands it to `deps.run`; that single seam is where
  a durable job queue plugs in.
- **Event** — catalogue event schedules fire when the platform sweep
  observes a matching `change_events` row (optionally filtered to one
  Dataset for `dataset.versioned`). Any stable record/dataset/sheet/review
  event can trigger (`dataset.versioned`, `record.created`, `review.decided`,
  … — see `PIPELINE_TRIGGER_EVENTS` in `src/lib/pipeline-schedule.ts`).
  A new event trigger starts at the workspace's current change sequence — it
  watches what happens from now on and does not replay history. Delivery is a
  polling approximation, but **at-least-once**: the cursor advances only with a durable disposition, failures are recorded in
  `api.pipeline_trigger_failures` and retried, and abandonment after the
  budget is explicit and visible. Trigger configuration stores the canonical
  catalogue name (wire aliases and the legacy `dataset_version_created`
  spelling are accepted at intake and normalized). Only `dataset.versioned`
  supplies an input version; other events fire with the schedule's
  configured inputs, and the other inputs follow their bindings (pinned, or
  the Dataset's latest version when the run starts). See the [event catalogue](../api/event-catalogue.md)
  for the full vocabulary.

## Incoming webhook triggers

**Starts and runs** creates, rotates or disables a Definition-scoped bearer token.
Only its SHA-256 hash is stored in `internal.pipeline_webhook_triggers`; the new
secret is shown once and never stored in a published configuration.

Send `POST /api/pipelines/webhook/<definition-id>` with `Authorization: Bearer
<token>`, an `Idempotency-Key`, and JSON `{ "parameters": {}, "inputVersions": {} }`.
Requests are bounded to 64 KiB and rate-limited. The configuring user's current
pipeline-management and workspace-write permissions are checked on every call.
The first delivery pins the latest published version. The same key replays that
run, including after a new version is published; changed inputs with the same
key return a conflict. A failed run can be retried explicitly from Run history.

Session-authenticated GET reads settings; same-origin PUT rotates or disables
the token. No external API credential scopes are widened by this endpoint.

## SDKs and local files

`client.pipelines` (TypeScript) and `client.pipelines` (Python, sync and async)
list pipelines, versions, runs, logs and outputs with `pipelines:read`, and
trigger a run through the webhook above using the pipeline's own secret (not the
API credential). `pipelines:write` saves draft versions through
`create_pipeline_definition_version` and
`update_pipeline_definition_version_draft`; both are limited to a personal token,
so a service credential is refused by the database. Drafts are never published
or run by the SDK.

`syncStep` / `sync_step` and `sheetbase push-step analysis.py|.ipynb
--workspace ... --pipeline ... [--step name] [--requirements requirements.txt]
[--runtime image]` put a local script or notebook (code cells in order, magics
commented out) into the main transform or a named step of the open draft, or
start a draft from the latest version. See `sdks/examples/python/push_step.py`.

## The version file (Advanced mode)

An Advanced pipeline is edited as one YAML file, the version file, instead of a
list of steps. It is the same version, in a different shape: the file is read
into the v2 configuration above and written back out of it, so nothing is stored
twice and a Standard pipeline's version can be written out as a file at any time.
**Convert to Advanced** in the ⋯ menu does that once for a pipeline (one way: a
file is not turned back into a step list), and saves the result as the draft.

The file has a header (`pipeline:` the display id or key, `version:`, optional
comments), then `parameters`, `inputs`, `steps` and `output`, using the same
names as the editor's fields in snake case (`skip_steps`, `only_if_rows`).
Comments are for people and are not stored: the next save writes the file out
without them. A no-code step keeps its `form` and its SQL is regenerated from it.
The Python runtime pin is the workspace's and is not written into the file.

The editor checks the file as it is typed, with the shared validator that judges
every version, and marks each mistake on its line and column. An unknown key or
step name gets a "did you mean" fix. **Compare with vN** shows a line diff of the
published version and the working file. The file never signs, approves or
publishes: Publish stays a button for a person.

`POST /api/pipelines/version-file` does the same reading and writing for tools:
`{text, pipeline?}` answers `{ok, configuration, problems, lineCount}`, and
`{configuration, pipeline}` answers `{text}`. Both take `datasets`, a map of dataset
numbers to ids (`{"DS-0298": "<uuid>"}`), so a file can name the dataset an input or
output uses by its number. It needs a session or a
`pipelines:read` token and saves nothing; saving is the existing draft calls.

From a repository or a terminal, `sheetbase push PL-0021 pipeline.yaml` saves the
file as the open draft (or starts one), and prints each mistake as
`file:line:column: message` with exit code 1 and nothing saved. `sheetbase pull
PL-0021 [file] [--version N]` writes the draft, or a version, out. Python has
`pipelines.push_version_file` and `pull_version_file` (sync and async), TypeScript
`pushVersionFile` and `pullVersionFile`. A push needs an Advanced
pipeline, or one with no version yet: `sheetbase push --create "Name" --workspace ID
pipeline.yaml` (`pipelines.create` in both SDKs) makes one and saves the file as its
first draft. The command line and the SDKs look dataset numbers up themselves.

A push also records itself on the draft with `record_pipeline_version_push`: who
pushed (the person the token belongs to), when, and the commit. `--commit` names
it; without the flag the command line uses `HEAD` of the file's git repository, if
it is in one. The editor shows it beside the command as "Last push: …". Recording
changes nothing else (not the configuration, not the revision) and never publishes.
The columns are `pushed_at`, `pushed_by_user_id` and `push_commit` on
`pipeline_definition_versions`.

### Starts in the file

A `starts:` block holds the pipeline's start rules, the same ones **Starts and
runs** sets: `conditions_match` (`all` or `any`), `window` (`days`, `from`, `to`,
`time_zone`), `min_new_rows`, `wait_minutes` and `missed_runs`. Rules left at
their defaults are not written. They belong to the pipeline, not to a version, so
saving the file replaces them as a whole through `set_pipeline_start_rules`; a
file with no `starts:` block leaves the pipeline's rules alone. Schedules and the
webhook stay on Starts and runs.

### Web call, remote job and lakehouse steps in the file

A `remote_job` step writes `connection`, `queue`, optional `secret` (the name of
one of the connection's secrets, never its value), `script` and `limit_minutes`.
A `web_call` step writes `connection`, `method` (`GET` or `POST`), `path`,
optional `secret`, `body` (POST only) and `items` (where the rows are in the
answer). A `lakehouse` step writes `tables` (the open tables it reads) and `sql`. Each
mistake is marked on its own key, with the same rules the editor and the
database apply.

### Several outputs, includes and parameter sets

A file writes one `output:` or a list under `outputs:` (not both). The first
output is the version's `output`; the rest are stored as `moreOutputs`, at most
nine. Each further output may name the step its rows come from with `from:`; a
version with a step list shows them read-only and says to edit them in the file.
All outputs write in the run's one transaction, each as its own Dataset Version
(the commit key carries the output's slot), and a failure in any of them fails
the run. The manifest lists the further ones under `furtherOutputs`. Two outputs
cannot write to the same place. Reproduce compares every output (the first row by row, the
further ones by digest, under `furtherOutputs` in the verdict), and actions and
notifications get `output` (the first) and `outputs` (all, first first) to
reference.

`include:` names reusable parameter sets and the parameters taken from each. A
set is a workspace record (`pipeline_parameter_sets`, key, name, parameters),
kept at `/pipelines/parameter-sets` and through `save_pipeline_parameter_set` and
`delete_pipeline_parameter_set` (stewards, admins, owners). The file shows the
included parameters once, under `include`; saving copies them into the version,
so changing a set never changes a version already saved. The reader takes the
sets in a `sets` map (key to parameters) on `POST /api/pipelines/version-file`,
and the SDKs' push sends the workspace's sets for you. A set change emits
`pipeline.parameter_set.created`, `.updated` or `.deleted`.

## Product integration

- **Authoring** (`/pipelines/$id/steps`): the parts of the pipeline are down the
  side (starts, data, each step, what to keep, settings) and one is open at a
  time, with the rows it gives below it. Choosing a dataset for an input keeps it
  as `datasetId`, so tries and runs need nothing picked. The steps before anything
  that reaches another system are tried again after each change, on the newest
  snapshot, and nothing is saved. Ask, action and notify steps show what they
  would ask, change or send; web calls, remote jobs and plugins wait for **Try**.
  Edits not saved yet are kept in the browser. Under **Keep the result**, a
  differently named column is matched to a field (`fieldMapping`). A Simple
  recipe's **When** adds the start it names when the recipe is saved. The run page leads with the
  result preview and a link to the Dataset and Dataset Version it wrote, or says
  that nothing was saved.
- **Agent operations** (`/pipelines/agents`) are **experimental** and outside the
  v1 scope; the page says so.
- **Dataset → Pipeline**: the `/datasets` Pipelines tab lists every published
  single-input Pipeline with a Run action pre-filled with the Dataset's
  latest Version id.
- **Sheet → Pipeline**: a Sheet Instance with a bound Dataset offers "Run
  Pipelines on this Dataset", landing on that Dataset's Pipelines tab.
- **Notebook → Pipeline**: a `pipeline_output` notebook block references a
  Pipeline run and pins the Dataset Version it produced (run + Dataset
  links; empty drafts allowed).

## Permissions

- **`pipelines.manage`** (owner/admin/steward): create/edit definitions,
  create/publish/retire versions, manage schedules, cancel any run, write run
  logs.
- **Any workspace writer**: start manual runs, run/inspect history, cancel
  their own runs.
- **Run actor only**: finalizing a run (complete/fail), recording outputs and
  writing stage logs — a non-actor writer can never forge a success result or
  inject misleading evidence. The executor runs as the run actor's identity.
- **Viewer**: read-only.
- Pipeline tables are read-only for request roles (RPCs only); the external
  `api_client` credential surface is **not** granted Pipeline access — the
  Pipeline API is out of scope for the external contract.

## Reproducibility

Identical manual requests replay the prior successful run. Definitions, inputs
and Python runtime identities are pinned; Python clock/randomness, current-state
ELN actions and external systems can still introduce non-determinism. Row order in the result is preserved from the transform's `ORDER
BY`; where no order is specified, row order is not part of the contract.

### Reproduce

A finished run can be run again to check it repeats. **Reproduce** (run page,
`POST /api/pipelines/reproduce`, the assistant card, or the **Reproduce a run**
pipeline action) loads the run's pinned version, parameters and inputs, checks
each input against the digest the manifest recorded, runs the steps in a
rolled-back scratch transaction and compares the rows with the original
(content digest first, then the output Dataset Version, then the stored
preview). Nothing is published; the verdict (`matches`, `differs` or `failed`,
with the first differences) is kept in `pipeline_reproductions`, shown in run
history and on the dataset version it produced, and sends
`pipeline.run.reproduced`. Python steps with a clock or randomness, current-state
actions and external systems can still make a run differ, which is what the
check is for. See [the provenance API](../api/provenance-api.md).

## Limits (v1, fixed)

| Limit                        | Value   |
| ---------------------------- | ------- |
| Transform statement length   | 20,000  |
| Transform execution time     | 60s     |
| Result rows per run          | 100,000 |
| Input rows per input version | 100,000 |
| Input schema fields          | 256     |
| Parameters / inputs          | 50 / 10 |

The executor uses a per-run advisory lock to prevent duplicate execution.
Database writes and outgoing deliveries roll back together on failure. Log
sequence values are monotonic allocation values and may contain gaps.
Cancellation records the terminal state immediately; in-flight analysis may
finish, but the next safe point rejects its output. A ten-minute database work
budget is checked between queries; the driver bounds an in-flight query.
