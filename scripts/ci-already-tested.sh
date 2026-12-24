#!/usr/bin/env bash
# For a push to main: prints "true" when the pushed commit has exactly the file
# tree of a merge-queue commit whose CI passed in full, journeys included. The
# queue tests the commit that then lands on main, so running every job again
# would only repeat it. Anything else (a push that skipped the queue, a hotfix,
# a tree that differs) prints "false" and main runs everything.
set -uo pipefail
repo="$GITHUB_REPOSITORY"
sha="$GITHUB_SHA"
tree="$(git rev-parse "$sha^{tree}")"
runs="$(gh api "repos/$repo/actions/workflows/ci.yml/runs?event=merge_group&status=success&per_page=30" --jq '.workflow_runs[]|.id' 2>/dev/null || true)"
for run in $runs; do
  head="$(gh api "repos/$repo/actions/runs/$run" --jq .head_sha 2>/dev/null || true)"
  [ -n "$head" ] || continue
  run_tree="$(gh api "repos/$repo/commits/$head" --jq .commit.tree.sha 2>/dev/null || true)"
  [ "$run_tree" = "$tree" ] || continue
  # The journeys must have run and passed, not been skipped, unless Scope
  # found nothing to test (the result job then ran and passed anyway).
  ok="$(gh api "repos/$repo/actions/runs/$run/jobs?per_page=100" --jq '[.jobs[]|select(.name=="Build and scientific workflow")|.conclusion]|first' 2>/dev/null || true)"
  count="$(gh api "repos/$repo/actions/runs/$run/jobs?per_page=100" --jq '.jobs|length' 2>/dev/null || echo 0)"
  if [ "$ok" = success ] && [ "${count:-0}" -ge 20 ]; then echo true; exit 0; fi
done
echo false
