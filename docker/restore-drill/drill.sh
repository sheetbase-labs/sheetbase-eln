#!/bin/sh
# Restore drill. Reads the live database, writes only to the scratch cluster
# inside this container. See docs/operations/railway-restore-drill.md.
#
# Source (read only):  SRC_HOST SRC_PORT SRC_USER SRC_PASSWORD SRC_DB
# Scratch bootstrap:   POSTGRES_USER POSTGRES_PASSWORD POSTGRES_DB and the four
#                      role passwords that docker/db/init/00-roles.sh reads
# PostgREST:           PGRST_JWT_SECRET
# Optional:            PROBE_APP_URL (wait for an app booted on the restore),
#                      PROBE_TIMEOUT (seconds, default 1200)
#
# Everything the operator needs is printed between DRILL_REPORT_BEGIN and
# DRILL_REPORT_END, then one DRILL_RESULT line: ok or failed.
set -eu

SRC_PORT="${SRC_PORT:-5432}"
RESTORE_DB="${RESTORE_DB:-sheetbase_restore}"
WORK=/tmp/drill
mkdir -p "$WORK"
now() { date +%s; }
START=$(now)
FAIL=""
fail() { FAIL="$FAIL
$1"; echo "DRILL_CHECK failed: $1"; }
finish() {
  echo "DRILL_RESULT $([ -z "$FAIL" ] && echo ok || echo failed)"
  if [ -n "$FAIL" ]; then echo "$FAIL"; fi
}

# 1. Scratch cluster: stock entrypoint (initdb, then 00-roles.sh), TCP on all
# interfaces so the throwaway app can reach it over the private network.
export PGHOST_SCRATCH=127.0.0.1
docker-entrypoint.sh postgres -c listen_addresses='*' >"$WORK/postgres.log" 2>&1 &
i=0
until PGPASSWORD="$POSTGRES_PASSWORD" psql -h 127.0.0.1 -U "$POSTGRES_USER" -d postgres -Atqc 'select 1' >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -gt 120 ]; then echo "scratch postgres did not start"; tail -20 "$WORK/postgres.log"; echo "DRILL_RESULT failed"; exit 1; fi
  sleep 1
done
echo "DRILL_STEP scratch postgres up"

# 2. Live side: one repeatable-read snapshot gives the row counts and the dump
# the same instant, so a busy database does not read as a mismatch.
COUNT_SQL=$(cat <<'SQL'
SELECT string_agg(
  format('SELECT %L AS t, count(*) AS n FROM %s', c.oid::regclass::text, c.oid::regclass),
  ' UNION ALL ' ORDER BY c.oid::regclass::text) AS q
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind IN ('r', 'p')
  AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_'
SQL
)
catalog_sql() { cat <<'SQL'
SELECT 'tables', count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p') AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_'
UNION ALL SELECT 'rls_tables', count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p') AND c.relrowsecurity AND n.nspname NOT IN ('pg_catalog','information_schema')
UNION ALL SELECT 'policies', count(*) FROM pg_policy
UNION ALL SELECT 'functions', count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_' AND p.prokind IN ('f','p') AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid=p.oid AND d.deptype='e')
UNION ALL SELECT 'indexes', count(*) FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_'
UNION ALL SELECT 'triggers', count(*) FROM pg_trigger WHERE NOT tgisinternal
UNION ALL SELECT 'views', count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('v','m') AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_'
UNION ALL SELECT 'migrations_applied', count(*) FROM drizzle.__drizzle_migrations
UNION ALL SELECT 'migration_latest', coalesce(max(created_at),0) FROM drizzle.__drizzle_migrations
ORDER BY 1;
SQL
}

rm -f "$WORK/live.fifo" "$WORK/snapshot" "$WORK/live-counts.txt" "$WORK/live-catalog.txt" "$WORK/counts.done"
mkfifo "$WORK/live.fifo"
export PGPASSWORD="$SRC_PASSWORD"
psql -h "$SRC_HOST" -p "$SRC_PORT" -U "$SRC_USER" -d "$SRC_DB" -X -q -At -F '|' -v ON_ERROR_STOP=1 \
  <"$WORK/live.fifo" >"$WORK/live-psql.out" 2>&1 &
LIVE_PSQL=$!
exec 3>"$WORK/live.fifo"
{
  say() { printf '%s\n' "$1"; }
  say "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;"
  say "\\o $WORK/snapshot"
  say "SELECT pg_export_snapshot();"
  say "\\o"
  say "$COUNT_SQL"
  say "\\gset"
  say "\\o $WORK/live-counts.txt"
  say ":q ORDER BY 1;"
  say "\\o $WORK/live-catalog.txt"
  catalog_sql
  say "\\o"
  say "\\! touch $WORK/counts.done"
} >&3
i=0
while [ ! -f "$WORK/counts.done" ]; do
  i=$((i + 1))
  if [ "$i" -gt 600 ] || ! kill -0 "$LIVE_PSQL" 2>/dev/null; then
    echo "could not read the live database:"; cat "$WORK/live-psql.out"; echo "DRILL_RESULT failed"; exit 1
  fi
  sleep 1
done
SNAPSHOT=$(cat "$WORK/snapshot")
echo "DRILL_STEP live snapshot $SNAPSHOT: $(wc -l <"$WORK/live-counts.txt") tables counted"

# 3. Dump from that snapshot. Custom format keeps owners, grants and ACLs.
DUMP_START=$(now)
pg_dump -h "$SRC_HOST" -p "$SRC_PORT" -U "$SRC_USER" -d "$SRC_DB" --snapshot="$SNAPSHOT" -Fc -f "$WORK/live.dump"
exec 3>&-
wait "$LIVE_PSQL" || true
DUMP_SECONDS=$(( $(now) - DUMP_START ))
DUMP_BYTES=$(wc -c <"$WORK/live.dump" | tr -d ' ')
DUMP_SHA=$(sha256sum "$WORK/live.dump" | cut -d' ' -f1)
echo "DRILL_STEP dump $DUMP_BYTES bytes in ${DUMP_SECONDS}s sha256 $DUMP_SHA"

# 4. Restore into a separate, empty database owned by migrator, stopping at the
# first error (an unknown role or extension is a finding, not noise).
export PGPASSWORD="$POSTGRES_PASSWORD"
RESTORE_START=$(now)
psql -h 127.0.0.1 -U "$POSTGRES_USER" -d postgres -X -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE $RESTORE_DB OWNER migrator"
if pg_restore -h 127.0.0.1 -U "$POSTGRES_USER" -d "$RESTORE_DB" --exit-on-error --no-password "$WORK/live.dump" 2>"$WORK/restore.err"; then
  echo "DRILL_STEP restored in $(( $(now) - RESTORE_START ))s"
else
  fail "pg_restore stopped: $(head -c 600 "$WORK/restore.err" | tr '\n' ' ')"
fi

# 5. Compare every table and the catalogue summary.
SC="psql -h 127.0.0.1 -U $POSTGRES_USER -d $RESTORE_DB -X -q -At -F |"
if [ -z "$FAIL" ]; then
  Q=$($SC -c "$COUNT_SQL")
  $SC -c "$Q ORDER BY 1" >"$WORK/restored-counts.txt"
  catalog_sql | $SC >"$WORK/restored-catalog.txt"
  if ! diff "$WORK/live-counts.txt" "$WORK/restored-counts.txt" >"$WORK/counts.diff"; then
    fail "row counts differ: $(head -c 600 "$WORK/counts.diff" | tr '\n' ' ')"
  fi
  if ! diff "$WORK/live-catalog.txt" "$WORK/restored-catalog.txt" >"$WORK/catalog.diff"; then
    fail "catalogue differs: $(head -c 600 "$WORK/catalog.diff" | tr '\n' ' ')"
  fi
fi

TABLES=$(wc -l <"$WORK/live-counts.txt" | tr -d ' ')
ROWS=$(awk -F'|' '{s+=$2} END{print s+0}' "$WORK/live-counts.txt")
EMPTY=$(awk -F'|' '$2==0{n++} END{print n+0}' "$WORK/live-counts.txt")
echo "DRILL_REPORT_BEGIN"
echo "tables_compared=$TABLES"
echo "tables_empty=$EMPTY"
echo "rows_total=$ROWS"
echo "dump_bytes=$DUMP_BYTES"
echo "dump_seconds=$DUMP_SECONDS"
echo "dump_sha256=$DUMP_SHA"
echo "--- largest tables (live | restored)"
sort -t'|' -k2 -nr "$WORK/live-counts.txt" | head -8 | while IFS='|' read -r t n; do
  r=$(grep -F "$t|" "$WORK/restored-counts.txt" 2>/dev/null | head -1 | cut -d'|' -f2 || true)
  echo "$t $n | ${r:-missing}"
done
echo "--- catalogue (live)"
cat "$WORK/live-catalog.txt"
echo "DRILL_REPORT_END"

# 6. PostgREST on the restore, then wait for an app that booted against it.
if [ -z "$FAIL" ]; then
  export PGRST_DB_URI="postgresql://authenticator:$POSTGREST_AUTHENTICATOR_PASSWORD@127.0.0.1:5432/$RESTORE_DB"
  export PGRST_DB_SCHEMAS=api PGRST_DB_ANON_ROLE=anon PGRST_SERVER_HOST='::' PGRST_SERVER_PORT=3000 PGRST_ADMIN_SERVER_PORT=3001
  postgrest >"$WORK/postgrest.log" 2>&1 &
  echo "DRILL_STEP postgrest started on the restore"
  if [ -n "${PROBE_APP_URL:-}" ]; then
    DEADLINE=$(( $(now) + ${PROBE_TIMEOUT:-1200} ))
    READY=""
    while [ "$(now)" -lt "$DEADLINE" ]; do
      READY=$(wget -qO- -T 5 "$PROBE_APP_URL/api/health/ready" 2>/dev/null || true)
      case "$READY" in *'"status":"ready"'*) break ;; esac
      sleep 10
    done
    echo "DRILL_APP_READY $READY"
    case "$READY" in *'"status":"ready"'*) ;; *) fail "app did not become ready on the restore" ;; esac
    for path in / /api/health/live; do
      code=$(wget -S -qO /dev/null -T 20 "$PROBE_APP_URL$path" 2>&1 | awk '/HTTP\//{c=$2} END{print c}' || true)
      echo "DRILL_APP_GET $path -> ${code:-none}"
      case "${code:-}" in 2*) ;; *) fail "GET $path returned ${code:-nothing}" ;; esac
    done
  fi
fi
finish
echo "DRILL_DONE total $(( $(now) - START ))s"
# Stay up so the operator can read the logs; the orchestrator deletes the service.
sleep 3600
