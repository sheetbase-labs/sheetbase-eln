# Install and upgrade rehearsal

Every pull request installs Sheetbase on an empty database, signs two people
in, loads a lab's data, then upgrades from a release two weeks older to the
change being tested. It fails if any step does. It is the first-day path of a
real lab, run before a customer finds a gap in it.

## What it does

`scripts/rehearsal/install-and-upgrade.sh` runs these in order:

1. Creates an empty database and its roles with `docker/db/init/00-roles.sh`,
   as the Postgres container does on first start.
2. Checks out the older release (`OLD_REV`), builds it, and starts it the way
   `pnpm deploy:apply` does: `scripts/upgrade.ts` (backup, migrate), PostgREST,
   the app, then `/api/health/ready` must say `ready` at the release's own
   migration. It runs with the production settings, so the production checks in
   [Running Sheetbase for your lab](self-hosting.md#what-production-insists-on)
   apply.
3. Signs `ada@lab.test` and `grace@lab.test` in with emailed links. A small
   mail server (`smtp-sink.mjs`, with TLS, as the app requires) catches the
   mail, and `client.mjs` opens the link and keeps the session.
4. Loads the design workspace seed and counts the rows of every data table.
5. Builds this checkout, stops the older release and starts this one the same
   way. The backup before the upgrade has to run, and both people must still be
   signed in. No table may have fewer rows than before.
6. Starts it once more: an upgrade with nothing to apply must be quiet.

It does not use Docker, so it does not test the images. The services are
processes named `postgres`, `postgrest` and `smtp.lab.test` through
`/etc/hosts`, which is all the production checks look at.

## Run it yourself

You need PostgreSQL 18 with pgvector (`vector.control` marked `trusted = true`,
as `docker/db/Dockerfile` does), the `postgrest` binary, Node from
`.node-version`, pnpm, and a built `sheetbase-components`.

```bash
OLD_REV=$(git rev-list -n1 --before='14 days ago' origin/main) \
COMPONENTS_PACKAGES=../sheetbase-components/packages \
PGPORT=5432 \
scripts/rehearsal/install-and-upgrade.sh
```

Logs for each release are in `/tmp/sheetbase-rehearsal/logs` (`REHEARSAL_DIR`).

## When it fails

A failure on the upgrade step usually means a release's code assumes a table or
column that the database does not have yet. The backup before an upgrade runs
the new release's code on the old database, so it must tolerate a database from
before the migrations in the release. A change to what the backup reads needs a
second look for the same reason.
