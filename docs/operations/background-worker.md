# Background worker

Sheetbase does two kinds of work. Pages and saves answer people straight away.
Everything else runs in the background: scheduled checks, reminders and
digests, webhook delivery, pipelines, search indexing, backups and lake
exports. The background work runs in its own process, the worker, so a slow job
can never hold the database connections or the time that pages and saves need.

## How it runs

By default the app starts the worker itself, as a second process in the same
container, and restarts it if it stops. You don't run anything extra.

`SHEETBASE_WORKER` changes this:

- `child` (default): the worker is a second process in the app's container.
- `inline`: one process does everything, as Sheetbase did before. It uses less
  memory, but a heavy job slows pages down.
- `on-demand`: for a small install on a host that bills for memory. The app
  keeps the light background checks and starts the worker only when the job
  queue has work: a job someone started, or a timed job that is due. The
  worker stops after a minute with nothing to do (`SHEETBASE_WORKER_QUIET_MS`).
  A job waits in the queue while the worker starts, usually a few seconds.
- `external`: the app only serves people. Run the worker yourself, as its own
  container from the same image, so it has its own CPU and memory:

  ```yaml
  worker:
    image: ${SHEETBASE_APP_IMAGE}
    command: ['node', 'scripts/start-worker.mjs']
    environment: # the same settings as the app
    restart: unless-stopped
  ```

  `compose.deploy.yaml` has this service under the `worker` profile. Set
  `SHEETBASE_WORKER=external` on the app when you start it.

Run exactly one worker. Jobs on the queue run once however many workers there
are, but some older background checks still run on a timer in each worker, so
a second worker would repeat them.

## The job queue

Jobs that are queued, retried or run on a schedule go through
[pg-boss](https://github.com/timgit/pg-boss), a job queue that keeps its tables
in the `pgboss` schema of the Sheetbase database. There is no extra service to
run. The database upgrade (`pnpm db:upgrade`, or the `migrate` service)
installs and upgrades those tables, and your database backups include them.

- A job queued by a save exists only if that save commits.
- A job someone started runs as them: their permissions, record locks and the
  audit trail apply, as if they had saved it themselves.
- A job cut off by a restart or a timeout is tried again, so each job saves in
  short steps that are safe to repeat.
- A schedule fires once per slot however many workers run. A slot missed while
  the worker was stopped runs once when it comes back.

Jobs on the queue today:

| Job                | When                                                                                 | Notes                                                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reagent-expiry`   | Every 6 hours                                                                        | Warns about reagent lots that expire within a week.                                                                                                             |
| `lake-refresh`     | When a workspace's open tables are due (checked every minute)                        | Writes one workspace's open tables. One runs and one waits per workspace; tables whose data has not changed are skipped, so a repeat run is cheap.              |
| `plugin-reindex`   | When a plugin is installed or an admin asks                                          | Indexes a plugin's records for search, as the person who asked. Stops early with one error on the plugin's run list if its first records all fail the same way. |
| `workspace-backup` | When a workspace's scheduled backup is due (checked hourly) or an admin asks for one | Makes one backup. One runs and one waits per workspace. **Back up now** in Settings still runs straight away, so you see the result.                            |

## Is it running?

**Settings > Diagnostics** shows **Background worker**: _Running_ while the
worker checks in, _Not running_ when it has stopped, and when it was last
heard from. The app's log shows `background worker started` when the worker
starts, `background worker stopped; restarting` if it exits, and
`job failed` with the job's name for each failed try.

## Installs that sleep when idle

With `SHEETBASE_IDLE_AFTER_MS` set, the app tells the worker when nobody has
used Sheetbase for that long. The worker then stops polling the database, so a
host that sleeps idle services can sleep the app and its database. The next
request wakes it. Leave the setting unset on an install that must run
scheduled jobs around the clock.
