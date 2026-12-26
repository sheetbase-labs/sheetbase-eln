#!/usr/bin/env bash
# Runs browser journeys on your machine against the production build, the way
# CI's journey jobs do, so a push does not wait for the merge queue to find a
# broken flow. CI runs the full set once in the merge queue.
#
#   pnpm journeys:local                  specs for what you changed, plus a smoke set
#   pnpm journeys:local tests/browser/journeys/core-loop.test.ts   chosen specs
#   JOURNEYS_ALL=1 pnpm journeys:local   the whole set (about 35 minutes on 4 cores)
#
# Needs Postgres 18 with pgvector, PostgREST and the built @sheetbase-labs
# packages (docs/development/testing.md). Prints the specs it ran so the PR
# body can list them.
set -euo pipefail
cd "$(dirname "$0")/.."

export npm_config_verify_deps_before_run=false pnpm_config_verify_deps_before_run=false
SMOKE=(
  tests/browser/journeys/newcomer.test.ts
  tests/browser/journeys/core-loop.test.ts
  tests/browser/route-smoke.test.ts
)

if [ ! -f .env.local ]; then cp .env.example .env.local; fi
set -a
# shellcheck disable=SC1091
. ./.env.local
set +a
export SHEETBASE_DEV_AUTH_FREE=false SHEETBASE_RATE_LIMIT_MAX=100000 E2E_SERVER=build

command -v postgrest >/dev/null || { echo 'postgrest is not installed (docs/development/testing.md)'; exit 1; }
if ! pg_isready -q -h localhost -p "${POSTGRES_PORT:-5432}" && command -v pg_ctlcluster >/dev/null; then
  sudo pg_ctlcluster 18 main start 2>/dev/null || pg_ctlcluster 18 main start 2>/dev/null || true
  sleep 2
fi
pg_isready -q -h localhost -p "${POSTGRES_PORT:-5432}" || { echo 'Postgres is not running on localhost (docs/development/testing.md)'; exit 1; }

specs=("$@")
if [ ${#specs[@]} -eq 0 ]; then
  if [ "${JOURNEYS_ALL:-}" = 1 ]; then
    specs=(tests/browser)
  else
    specs=("${SMOKE[@]}")
    changed="$(git diff --name-only origin/main...HEAD 2>/dev/null || true)"
    # Browser specs the branch changed or added.
    while read -r f; do
      case "$f" in tests/browser/*.test.ts) [ -f "$f" ] && specs+=("$f") ;; esac
    done <<<"$changed"
    # Specs that mention a feature or component folder the branch changed.
    folders="$(grep -oE '^src/(features|components|routes)/[a-z0-9-]+' <<<"$changed" | sed 's#.*/##' | sort -u || true)"
    for folder in $folders; do
      while read -r f; do [ -n "$f" ] && specs+=("$f"); done < <(find tests/browser -name '*.test.ts' -print0 | xargs -0 grep -lw -- "$folder" | head -4)
    done
    mapfile -t specs < <(printf '%s\n' "${specs[@]}" | awk '!seen[$0]++' | head -16)
    # Shared code reaches every journey, and most queue failures were in a
    # journey outside the changed area, so the picked specs are not enough.
    if grep -qE '^(src/lib/|src/db/|drizzle/|src/components/(shell|layout)|src/routes/__root)' <<<"$changed"; then
      echo 'Shared code changed: the specs below are a start. JOURNEYS_ALL=1 pnpm journeys:local runs every journey.'
    fi
  fi
fi

echo 'Journeys to run:'
printf '  %s\n' "${specs[@]}"
[ -n "${JOURNEYS_DRY:-}" ] && exit 0

echo '==> Applying migrations and the design seed'
node scripts/migrate-once.mjs >/dev/null
if [ "$(psql "$DATABASE_URL" -tAc "select count(*) from api.records where kind = 'experiment'" 2>/dev/null || echo 0)" -lt 10 ]; then
  node_modules/.bin/tsx src/db/seed/run.ts --design >/dev/null
fi
psql "$MIGRATION_DATABASE_URL" -qc "update api.workspace_settings set setup_completed_at = now() where workspace_id = '00000000-0000-4000-8000-000000000300' and setup_completed_at is null" >/dev/null

echo '==> PostgREST'
if ! curl -fsS "http://localhost:${POSTGREST_ADMIN_PORT:-3002}/ready" >/dev/null 2>&1; then
  nohup ./scripts/postgrest.sh >/tmp/journeys-postgrest.log 2>&1 &
  for _ in $(seq 1 30); do curl -fsS "http://localhost:${POSTGREST_ADMIN_PORT:-3002}/ready" >/dev/null 2>&1 && break; sleep 1; done
fi

echo '==> Production build'
NODE_OPTIONS=--max-old-space-size=8192 node_modules/.bin/vite build >/tmp/journeys-build.log 2>&1 || { tail -20 /tmp/journeys-build.log; exit 1; }

if [ -z "${CHROMIUM_PATH:-}" ]; then
  for c in /opt/pw-browsers/chromium-*/chrome-linux64/chrome; do [ -x "$c" ] && export CHROMIUM_PATH="$c"; done
fi

echo '==> Journeys'
exec node_modules/.bin/playwright test "${specs[@]}" --project=browser --workers=3 --reporter=list
