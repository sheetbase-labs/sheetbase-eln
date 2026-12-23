#!/usr/bin/env bash
# For a push to main: prints "true" when the pushed commit has exactly the file
# tree of a pull request head whose CI passed in full. A rebase merge of an
# up-to-date PR produces that case, and running every job again would only
# repeat it. Any difference (another PR merged first, a conflict fixed by hand)
# prints "false", so two PRs that break each other are still caught on main.
set -uo pipefail
repo="$GITHUB_REPOSITORY"
sha="$GITHUB_SHA"
tree="$(git rev-parse "$sha^{tree}")"
pr_head="$(gh api "repos/$repo/commits/$sha/pulls" --jq '[.[]|select(.merged_at!=null)][0].head.sha' 2>/dev/null || true)"
if [ -z "$pr_head" ] || [ "$pr_head" = null ]; then echo false; exit 0; fi
pr_tree="$(gh api "repos/$repo/commits/$pr_head" --jq .commit.tree.sha 2>/dev/null || true)"
if [ "$tree" != "$pr_tree" ]; then echo false; exit 0; fi
# Every job of the PR's CI run must have finished green (skipped counts).
run="$(gh api "repos/$repo/actions/workflows/ci.yml/runs?head_sha=$pr_head&event=pull_request&per_page=5" --jq '[.workflow_runs[]|select(.status=="completed")]|sort_by(.created_at)|last|.id' 2>/dev/null || true)"
if [ -z "$run" ] || [ "$run" = null ]; then echo false; exit 0; fi
bad="$(gh api "repos/$repo/actions/runs/$run/jobs?per_page=100" --jq '[.jobs[]|select(.conclusion!="success" and .conclusion!="skipped")]|length' 2>/dev/null || echo 1)"
count="$(gh api "repos/$repo/actions/runs/$run/jobs?per_page=100" --jq '.jobs|length' 2>/dev/null || echo 0)"
if [ "$bad" = 0 ] && [ "${count:-0}" -ge 20 ]; then echo true; else echo false; fi
