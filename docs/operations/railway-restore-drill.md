# Railway restore drill

Proves that the live Railway database can be dumped, restored into a separate
database and booted by the app, without touching the live services. It is the
Railway counterpart of the Compose [restore drill](recovery.md#run-the-populated-restore-drill).

## What backups exist on Railway

Check these before relying on any of them:

| Layer                                                                     | State on 2 December 2026                                                                                      |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Railway volume backups of `postgres-volume`                               | None taken and no schedule set (`volumeInstanceBackupList` and `volumeInstanceBackupScheduleList` are empty). |
| Workspace backups ([export and backups](workspace-export-and-backups.md)) | Written into the same database by default, so they protect against mistakes, not against losing the database. |
| Backup before an upgrade (`pnpm db:upgrade`)                              | Same destination as above.                                                                                    |
| `pnpm backup:run` and the Compose drill                                   | Docker-only: they need the database container and the `object-storage` volume, which Railway does not have.   |
| This drill (`scripts/railway-restore-drill.mjs`)                          | Dumps the live database and proves the dump restores and the app boots on it. It keeps nothing afterwards.    |

The demo keeps files in the database (`FILE_STORAGE_BACKEND=database`), so a
database dump is the whole of its data. A deployment that keeps files in object
storage needs the object store restored too; this drill does not cover that.

## How it works

`scripts/railway-restore-drill.mjs` creates two throwaway services in the
`production` environment of the `sheetbase-eln` project, waits, reads the
result and deletes them:

1. **`restore-drill`** (`docker/restore-drill`, built from this repository).
   One container with a scratch PostgreSQL 18 (pgvector, and the same role
   bootstrap as `docker/db/init/00-roles.sh`) and a PostgREST. Its
   `drill.sh`:
   - opens one repeatable-read, read-only snapshot on the live database and,
     inside it, counts the rows of every table and summarises the catalogue
     (tables, RLS tables, policies, functions, indexes, triggers, views and the
     migration bookkeeping);
   - runs `pg_dump -Fc --snapshot=…` from that same snapshot, so a busy
     database does not read as a mismatch;
   - creates an empty `sheetbase_restore` database owned by `migrator` and runs
     `pg_restore --exit-on-error` into it, so an unknown role or extension is a
     finding and not noise;
   - counts every table and the catalogue again on the restore and diffs both
     against the live numbers;
   - starts PostgREST on the restore and waits for the app below.
2. **`restore-drill-app`**. The same repository and `Dockerfile.railway` as the
   live app, with its database URLs pointed at the restore, no public domain
   and the idle gate on a two-second timer so background sweeps (webhook
   deliveries and the like) stay paused except while it is probed. It runs
   `migrate-once` (which must find nothing to do) and then serves.
   `drill.sh` calls `/api/health/ready`, which checks the database, the
   migration state and PostgREST, then `/` and `/api/health/live`.

Credentials are Railway variable references (`${{postgres.POSTGRES_PASSWORD}}`
and so on): the script and the container never see a value in the repository,
and the scratch services are on the private network only.

## Running it

```bash
export RAILWAY_API_TOKEN=…            # a project token or account token
node scripts/railway-restore-drill.mjs \
  --branch main --app-branch main \
  --json restore-drill-report.json
```

It takes about 15 to 25 minutes, nearly all of it building the app image.
Exit code 0 means the drill printed `DRILL_RESULT ok`. The services are deleted
in a `finally`; if the run is killed, `--cleanup-only` removes leftovers, and a
new run removes them first. `--keep` leaves them up to inspect.

Cost: two small services for the length of one build, then nothing. The live
services are only read from. The drill refuses to run if it cannot find the
`sheetbase-eln` project, its `production` environment and the `postgres` and
`app` services by name, and never touches any other project.

## What passing proves, and what it does not

Passing proves that the live database dumps cleanly, that the dump restores into
an empty database with owners and grants preserved, that every table has the
same number of rows and the catalogue the same shape, and that the current app
boots on the restore and answers its readiness check.

It does not prove: that Railway's own volume could be restored (restoring a
volume backup replaces the live volume, so it is not exercised here), that an
off-host copy exists, how long a restore takes at a larger size than today's, or
that restored data is semantically right beyond the counts.

## Results

| Date            | Source                          | Result | What it showed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------- | ------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2 December 2026 | Live `sheetbase-eln` `postgres` | Passed | 377 tables and 60,700 rows (182 tables empty), dump of 27.7 MB in 4 s, restore in 26 s. Every table's row count matched, and so did functions (1,773), indexes (1,058), policies (856), RLS tables (282), triggers (443), views (513) and the 253 applied migrations. The app booted on the restore: `migrate-once` found nothing to apply, `/api/health/ready` returned `ready` with the migration compatible and PostgREST up, and `/` returned 200. Both throwaway services were deleted; the live app and database stayed up. |

How the first runs failed is worth knowing before a change to the script:
the repository's root `railway.json` forces `Dockerfile.railway` and a readiness
healthcheck on every service connected to this repository, so the drill
container builds from its own root directory (`docker/restore-drill`, which has
its own `railway.json`); the app cannot start until the restored database
exists, so the script creates it only after the restore step; and the app must
not set `HOST=::` (the server builds its own URL from it).

## Gaps this drill leaves open

- **No Railway volume backups.** There is no backup and no schedule on
  `postgres-volume`. The drill proves a logical dump restores; it does not make
  a copy that outlives the volume. Turning on a daily volume backup in the
  Railway dashboard (or `volumeInstanceBackupScheduleUpdate`) closes this, at
  a cost the owner should decide.
- **No off-host copy.** Workspace backups default to the same database. Point
  `SHEETBASE_BACKUP_S3_BUCKET` at a bucket on another provider.
- **Nothing runs the drill on a schedule.** It is a command to run before a
  release that changes the schema, and after any change to the database
  service. Each run should add a row to the table above.
