# Sheetbase ELN

Electronic lab notebook for biopharma R&D: TypeScript, PostgreSQL/PostgREST and
a TanStack Start frontend.

## Before consequential work

Read `docs/knowledge/NEXT.md` (the current hand-off) and
`docs/knowledge/README.md` (the map), then the named task, accepted ADRs and the
canonical contracts it touches. Search is discovery; open the source.
`docs/knowledge/agent/workflows.md` covers review, proposal and implementation.
History explains why; accepted decisions, code and tests decide.

## Judgment rules

These are the parts a check cannot decide. Everything else lives in a script,
type or test.

- Extend the canonical model (Notebook, Sheet, Dataset, Model/Record) before
  adding a parallel table, API or shadow store. One authority per write.
- Stable UUIDs are identity; names, labels and row positions are not. Keep live
  and pinned evidence distinct.
- Pre-release: remove superseded paths instead of adding compatibility shims.
  `docs/knowledge/decisions/context/retired-approaches.md` lists what not to
  resurrect.
- Work one named task at a time and finish its exit criterion. Do not broaden
  into adjacent roadmap work; land a shared foundation as its own small PR.
- Review the diff and trace the real path. A PR summary or a green component
  test is not evidence.
- A feature ships all four surfaces in the same PR (API, MCP, assistant,
  webhooks), or the PR says why one does not apply.
- Never expose attestation, signing, approval, release or a one-time secret to
  an agent token. Schema authoring is `schema:write`; publishing is
  `schema:publish`.
- Never put secret values in an issue, PR, log, commit or agent message.
- Never merge on a red main.

## Commands

`pnpm dev` · `pnpm validate` (full) · `pnpm check` · `pnpm typecheck` ·
`pnpm test` · `pnpm test:db` · `pnpm test:api` · `pnpm test:browser`.
New migration: `pnpm db:new <name>`, SQL by hand.

## Conventions with a check

Change the check, not this list.

- Copy: `src/copy`, read with `t()` (`pnpm check:copy`).
- Dates, people, statuses: `#/lib/format-date`, `Person`, `statusWord`
  (`pnpm check:dates`).
- Tables: the shared `Table` components (`pnpm check:tables`).
- Feature entries: one folder per feature, `src/features/<name>/`
  (`src/features/features.test.ts`).
- Integration coverage: `src/lib/integration-coverage.test.ts`.
- Test globals: `vi.stubGlobal`; the shared setup restores them
  (`pnpm check:test-globals`).
- Agent text: budgets, links, symlinks (`pnpm check:agent-text`).
- Commits: `scripts/lib/commit-rules.mjs` (author, Conventional Commits, no
  assistant credit, no merge commits, no `claude/` branches).
- Generated route tree, OpenAPI contract, SDK `_generated/` and features
  `*.gen.ts` are ignored; never commit one.

## Design and operations

Product design: `.agent/design/skills/product-design/SKILL.md` and
`.agent/design/design.md` (submodule: `git submodule update --init .agent/design`).
`PRODUCT.md` and `DESIGN.md` are symlinks to the canonical documents; keep them
symlinks. Deployment, environments and runbooks: `docs/operations/`.
Browser data goes through the same-origin `/api/db/*` proxy, never directly to
PostgREST.
