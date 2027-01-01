#!/usr/bin/env bash
# Rehearse what a lab does: install Sheetbase on an empty server, sign two
# people in, then upgrade to this checkout from an older release with their
# data in place.
#
# It follows docs/operations/self-hosting.md the way the deploy stack does:
# the roles come from docker/db/init/00-roles.sh, migrations run through
# scripts/upgrade.ts (backup first), PostgREST and the app run with the
# production settings (HTTPS address, service host names, a way to sign in,
# artifact digest and expected migration), and readiness has to pass. Docker
# is not needed: the services are plain processes named postgres and
# postgrest through /etc/hosts, which is all the production checks look at.
#
#   OLD_REV=<commit> scripts/rehearsal/install-and-upgrade.sh
#
# Needs: PostgreSQL 18 with pgvector (vector.control marked trusted, as the
# docker/db image does) running and reachable by the postgres OS user, the
# postgrest binary, Node from .node-version, pnpm, openssl, and
# COMPONENTS_PACKAGES pointing at a built sheetbase-components/packages.
set -euo pipefail

NEW_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OLD_REV="${OLD_REV:?Set OLD_REV to the commit to install first}"
REHEARSAL_DIR="${REHEARSAL_DIR:-/tmp/sheetbase-rehearsal}"
COMPONENTS_PACKAGES="${COMPONENTS_PACKAGES:-$NEW_DIR/../sheetbase-components/packages}"
PGPORT="${PGPORT:-5432}"
APP_PORT=3000
PGRST_PORT=3000
PGRST_ADMIN_PORT=3001
SMTP_PORT=2525
EMAILS=(ada@lab.test grace@lab.test)

export REHEARSAL_DIR APP_PORT
export BETTER_AUTH_URL="https://sheetbase.lab.test"
export NODE_EXTRA_CA_CERTS="$REHEARSAL_DIR/smtp.pem"

say() { printf '\n==> %s\n' "$*"; }
as_postgres() { if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else sudo -u postgres bash -c "$*"; fi; }
as_root() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi; }

pids=()
cleanup() {
  for pid in "${pids[@]:-}"; do
    if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; fi
  done
  stop_stack
}
trap cleanup EXIT

stop_stack() {
  # Only the app and PostgREST: the database and the mail sink keep running.
  for name in app postgrest; do
    if [ -f "$REHEARSAL_DIR/$name.pid" ]; then
      local pid
      pid="$(cat "$REHEARSAL_DIR/$name.pid")"
      if [ -n "$pid" ]; then
        kill "$pid" 2>/dev/null || true
        # The app lets its background worker finish what it is running first.
        for _ in $(seq 1 40); do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
      fi
      : > "$REHEARSAL_DIR/$name.pid"
    fi
  done
  sleep 1
}

# The background worker runs in its own process and checks in to the job
# queue, which the upgrade installed.
expect_worker() {
  local label="$1" live=''
  for _ in $(seq 1 60); do
    live="$(PGPASSWORD="$POSTGRES_PASSWORD" psql -h 127.0.0.1 -p "$PGPORT" -U sheetbase -d sheetbase -Atq -c "
      select count(*) from pgboss.instance
      where name = 'sheetbase-worker' and stopped_on is null
        and heartbeat_on > now() - interval '2 minutes'" 2>/dev/null || true)"
    [ "${live:-0}" -ge 1 ] && break
    sleep 1
  done
  if [ "${live:-0}" -lt 1 ]; then
    echo "FAIL the $label release's background worker never checked in"
    tail -n 40 "$REHEARSAL_DIR/logs/$label-app.log"
    exit 1
  fi
  grep -q '"background worker started"' "$REHEARSAL_DIR/logs/$label-app.log" \
    || { echo "FAIL the $label release did not start its worker process"; exit 1; }
  echo "background worker running"
}

say "Prepare a clean working folder"
as_postgres "psql -p $PGPORT -qAtc 'select 1'" >/dev/null
if [ -d "$REHEARSAL_DIR/old" ]; then
  git -C "$NEW_DIR" worktree remove --force "$REHEARSAL_DIR/old" >/dev/null 2>&1 || true
fi
mkdir -p "$REHEARSAL_DIR/mail" "$REHEARSAL_DIR/logs"
find "$REHEARSAL_DIR/mail" "$REHEARSAL_DIR/cookies" -type f -delete 2>/dev/null || true

# Production refuses localhost, so the services get their compose names.
for entry in "127.0.0.1 postgres" "127.0.0.2 postgrest" "127.0.0.1 smtp.lab.test"; do
  grep -qxF "$entry" /etc/hosts || echo "$entry" | as_root tee -a /etc/hosts >/dev/null
done

say "Write .env.production the way docs/operations/vps-deployment.md says"
secret() { openssl rand -hex 24; }
POSTGRES_PASSWORD="$(secret)"
POSTGREST_AUTHENTICATOR_PASSWORD="$(secret)"
MIGRATOR_PASSWORD="$(secret)"
FORMULA_WRITER_PASSWORD="$(secret)"
PIPELINE_SANDBOX_PASSWORD="$(secret)"
cat > "$REHEARSAL_DIR/.env.production" <<ENV
POSTGRES_DB=sheetbase
POSTGRES_USER=sheetbase
POSTGRES_PASSWORD=$POSTGRES_PASSWORD
POSTGREST_AUTHENTICATOR_PASSWORD=$POSTGREST_AUTHENTICATOR_PASSWORD
MIGRATOR_PASSWORD=$MIGRATOR_PASSWORD
FORMULA_WRITER_PASSWORD=$FORMULA_WRITER_PASSWORD
PIPELINE_SANDBOX_PASSWORD=$PIPELINE_SANDBOX_PASSWORD
DATABASE_URL=postgresql://sheetbase:$POSTGRES_PASSWORD@postgres:$PGPORT/sheetbase
MIGRATION_DATABASE_URL=postgresql://migrator:$MIGRATOR_PASSWORD@postgres:$PGPORT/sheetbase
FORMULA_DATABASE_URL=postgresql://formula_runtime:$FORMULA_WRITER_PASSWORD@postgres:$PGPORT/sheetbase
PIPELINE_SANDBOX_DATABASE_URL=postgresql://pipeline_sandbox:$PIPELINE_SANDBOX_PASSWORD@postgres:$PGPORT/sheetbase
PGRST_DB_URI=postgresql://authenticator:$POSTGREST_AUTHENTICATOR_PASSWORD@postgres:$PGPORT/sheetbase
PGRST_JWT_SECRET=$(secret)
BETTER_AUTH_SECRET=$(secret)
BETTER_AUTH_URL=$BETTER_AUTH_URL
POSTGREST_URL=http://postgrest:$PGRST_PORT
POSTGREST_ADMIN_URL=http://postgrest:$PGRST_ADMIN_PORT
SHEETBASE_ENV=production
SHEETBASE_SECRET_SOURCE=secret-manager
SHEETBASE_READINESS_URL=http://127.0.0.1:$APP_PORT/api/health/ready
FILE_STORAGE_BACKEND=local
FILE_STORAGE_DIR=$REHEARSAL_DIR/objects
SHEETBASE_BACKUP_DIR=$REHEARSAL_DIR/backups
EMAIL_LOGIN_ENABLED=true
EMAIL_LOGIN_ALLOWED_DOMAINS=lab.test
SMTP_HOST=smtp.lab.test
SMTP_PORT=$SMTP_PORT
SMTP_FROM=sheetbase@lab.test
ENV

say "Start the mail sink the app will send sign-in links to"
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$REHEARSAL_DIR/smtp.key" \
  -out "$REHEARSAL_DIR/smtp.pem" -days 2 -subj "/CN=smtp.lab.test" \
  -addext "subjectAltName=DNS:smtp.lab.test" 2>/dev/null
node "$NEW_DIR/scripts/rehearsal/smtp-sink.mjs" "$SMTP_PORT" "$REHEARSAL_DIR/mail" \
  "$REHEARSAL_DIR/smtp.pem" "$REHEARSAL_DIR/smtp.key" &
pids+=($!)

say "Create the database and its roles (what the postgres container does on first start)"
as_postgres "psql -p $PGPORT -q -c 'drop database if exists sheetbase with (force)'"
for role in sheetbase anon authenticated api_client authenticator migrator formula_writer formula_runtime pipeline_worker pipeline_sandbox reporting_reader reporting_owner service_role; do
  as_postgres "psql -p $PGPORT -q -c 'drop role if exists $role'" >/dev/null 2>&1 || true
done
as_postgres "psql -p $PGPORT -v ON_ERROR_STOP=1 -q -c \"create role sheetbase superuser login password '$POSTGRES_PASSWORD'\" -c 'create database sheetbase owner sheetbase'"
(
  set -a
  . "$REHEARSAL_DIR/.env.production"
  set +a
  PGHOST=127.0.0.1 PGPORT=$PGPORT PGPASSWORD=$POSTGRES_PASSWORD sh "$NEW_DIR/docker/db/init/00-roles.sh" >/dev/null
)

# start_stack <checkout> <label>: what deploy:apply does, in order. Upgrade
# (backup, migrate), PostgREST, the app, then wait for /api/health/ready.
start_stack() {
  local dir="$1" label="$2"
  local expected
  expected="$(cd "$dir" && node --input-type=module -e "
    import { readJournal } from './scripts/lib/migrations.mjs'
    process.stdout.write(String(readJournal().entries.at(-1).when))")"

  (
    set -a
    . "$REHEARSAL_DIR/.env.production"
    set +a
    export SHEETBASE_ARTIFACT_VERSION="rehearsal-$label"
    export SHEETBASE_ARTIFACT_DIGEST="sha256:$(printf '%s' "$label" | sha256sum | cut -c1-64)"
    export SHEETBASE_EXPECTED_MIGRATION="$expected"

    cd "$dir"
    node --import tsx scripts/upgrade.ts 2>&1 | tee "$REHEARSAL_DIR/logs/$label-upgrade.log"

    PGRST_SERVER_HOST=127.0.0.2 PGRST_ADMIN_SERVER_HOST=127.0.0.2 \
      PGRST_SERVER_PORT=$PGRST_PORT PGRST_ADMIN_SERVER_PORT=$PGRST_ADMIN_PORT \
      PGRST_DB_SCHEMAS=api PGRST_DB_ANON_ROLE=anon \
      nohup postgrest > "$REHEARSAL_DIR/logs/$label-postgrest.log" 2>&1 &
    echo $! > "$REHEARSAL_DIR/postgrest.pid"

    for _ in $(seq 1 30); do curl -fs "http://127.0.0.2:$PGRST_ADMIN_PORT/ready" >/dev/null && break; sleep 1; done

    HOST=127.0.0.1 PORT=$APP_PORT nohup node scripts/serve-production.mjs \
      > "$REHEARSAL_DIR/logs/$label-app.log" 2>&1 &
    echo $! > "$REHEARSAL_DIR/app.pid"
  )

  local ready=''
  for _ in $(seq 1 60); do
    ready="$(curl -fs "http://127.0.0.1:$APP_PORT/api/health/ready" || true)"
    case "$ready" in *'"status":"ready"'*) break ;; esac
    sleep 1
  done
  echo "$ready"
  case "$ready" in
    *'"status":"ready"'*"\"applied\":\"$expected\""*) ;;
    *)
      echo "FAIL the $label release did not become ready"
      tail -n 40 "$REHEARSAL_DIR/logs/$label-app.log"
      exit 1
      ;;
  esac
}

# Exact row counts of every table the lab's data lives in, for comparing
# before and after the upgrade.
snapshot() {
  PGPASSWORD="$POSTGRES_PASSWORD" psql -h 127.0.0.1 -p "$PGPORT" -U sheetbase -d sheetbase -Atq -F ' ' -c "
    select table_schema || '.' || table_name,
      (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text
    from information_schema.tables
    where table_type = 'BASE TABLE'
      and (table_schema = 'api' or (table_schema = 'public' and table_name in ('user', 'account', 'session')))
    order by 1" > "$1"
}

# --- Install the older release on the empty server ---------------------------
say "Check out the older release ($OLD_REV) and install it"
OLD_DIR="$REHEARSAL_DIR/old"
git -C "$NEW_DIR" worktree add --detach "$OLD_DIR" "$OLD_REV" >/dev/null 2>&1
(
  cd "$OLD_DIR"
  node scripts/railway-link-components.mjs "$COMPONENTS_PACKAGES"
  pnpm install --frozen-lockfile --ignore-scripts >/dev/null
  SHEETBASE_ENV=production NODE_OPTIONS=--max-old-space-size=8192 node_modules/.bin/vite build >"$REHEARSAL_DIR/logs/old-build.log" 2>&1
)

say "Start the older release (backup, migrate, PostgREST, app, readiness)"
start_stack "$OLD_DIR" old

say "Sign two people in with emailed links"
for email in "${EMAILS[@]}"; do node "$NEW_DIR/scripts/rehearsal/client.mjs" signin "$email"; done
for email in "${EMAILS[@]}"; do node "$NEW_DIR/scripts/rehearsal/client.mjs" check "$email"; done

say "Load the lab's data (the design workspace seed)"
# Older releases give the seed's fixture sessions an expiry of the design clock
# plus 90 days (24 December 2026), and the seed fails once they are past it.
# The sessions are throwaway test data, so run the older seed with them
# expiring 90 days from now. A release that no longer has the line is left as it is.
sed -i 's/new Date(DESIGN_CLOCK.getTime() + 90 \* 86_400_000)/new Date(Date.now() + 90 * 86_400_000)/' "$OLD_DIR/src/db/seed/design.ts"
# Older releases also look for their demo reports under 2026, while the database
# numbers reports by the current year, so the seed fails from January 2027.
sed -i "s/RPT-2026-/RPT-$(date -u +%Y)-/g" "$OLD_DIR/src/db/seed/design-quality.ts" "$OLD_DIR/src/db/seed/design.ts"
(
  set -a
  . "$REHEARSAL_DIR/.env.production"
  set +a
  cd "$OLD_DIR"
  node_modules/.bin/tsx src/db/seed/run.ts --design 2>&1 | tail -n 2
)
# The seed's waiting prompt expires a day after its run starts, and the seed
# puts that run on today's date, so after a certain hour of the day it is already
# expired. The older release's sweep then answers it and deletes it a minute
# later, and the count after the upgrade is one short. Keep it open while the
# rehearsal counts, so the table is still compared.
PGPASSWORD="$POSTGRES_PASSWORD" psql -h 127.0.0.1 -p "$PGPORT" -U sheetbase -d sheetbase -qAt \
  -c "update api.pipeline_run_prompts set expires_at = now() + interval '30 days' where answer is null and expires_at is not null"
snapshot "$REHEARSAL_DIR/before.txt"
echo "tables counted: $(wc -l < "$REHEARSAL_DIR/before.txt")"

# --- Upgrade to this checkout ------------------------------------------------
say "Build this checkout while the older release is still serving"
(
  cd "$NEW_DIR"
  SHEETBASE_ENV=production NODE_OPTIONS=--max-old-space-size=8192 node_modules/.bin/vite build >"$REHEARSAL_DIR/logs/new-build.log" 2>&1
)

say "Upgrade: stop the old release, back up, migrate, start this one"
stop_stack
start_stack "$NEW_DIR" new
expect_worker new
grep -h 'before upgrade' "$REHEARSAL_DIR/logs/new-upgrade.log" || { echo "FAIL no backup line in the upgrade output"; exit 1; }

say "The people and their data are still there"
for email in "${EMAILS[@]}"; do node "$NEW_DIR/scripts/rehearsal/client.mjs" check "$email"; done
snapshot "$REHEARSAL_DIR/after.txt"
lost="$(LC_ALL=C join <(LC_ALL=C sort "$REHEARSAL_DIR/before.txt") <(LC_ALL=C sort "$REHEARSAL_DIR/after.txt") | awk '$3 < $2 { print $1 ": " $2 " rows before, " $3 " after" }')"
if [ -n "$lost" ]; then
  echo "FAIL the upgrade lost rows:"
  echo "$lost"
  exit 1
fi
echo "no table lost rows"

say "A second upgrade has nothing left to do"
stop_stack
if pgrep -f 'scripts/start-worker.mjs' >/dev/null; then
  echo "FAIL the worker outlived the app that started it"
  exit 1
fi
start_stack "$NEW_DIR" again
expect_worker again

say "Install and upgrade rehearsal passed"
