#!/usr/bin/env bash
# The final say of the "Build and scientific workflow" check, which the merge
# queue requires. GitHub counts a skipped job as passed, so skipping has to be
# a decision this script agrees with, not something that can go unnoticed:
#
#   - Static and unit tests run on every pull request push. The other jobs may
#     be skipped on a pull request (the queue runs them); a failed or cancelled
#     job still fails it.
#   - Anywhere else (merge queue, main, manual run), every job must have run
#     and passed when the change touches code. Server jobs are exempt only when
#     Scope found no server change. A change that touches no code skips all.
#   - A failed Scope fails it, because every job after Scope would be skipped.
#
# Environment: EVENT, CODE, SERVER, SCOPE (the Scope job's result).
# Arguments: one `job=result` per job (for example `unit=success`).
set -uo pipefail

if [ "${SCOPE:-}" != success ]; then
  echo "Scope did not succeed (${SCOPE:-unknown}), so nothing was checked."
  exit 1
fi

status=0

for pair in "$@"; do
  name="${pair%%=*}"
  result="${pair#*=}"

  # needed: must have run when the change touches code. deep: a pull request
  # may leave it to the queue.
  needed=true
  deep=true

  case "$name" in
    static | unit)
      deep=false
      ;;
    acceptance) ;;
    *)
      needed="${SERVER:-false}"
      ;;
  esac

  case "$result" in
    success)
      continue
      ;;
    skipped)
      if [ "${CODE:-}" != true ] || [ "$needed" != true ] || { [ "${EVENT:-}" = pull_request ] && [ "$deep" = true ]; }; then
        continue
      fi
      echo "$name was skipped, but this run must run it (event ${EVENT:-unknown}, code change)."
      status=1
      ;;
    *)
      echo "$name finished with: $result"
      status=1
      ;;
  esac
done

exit "$status"
