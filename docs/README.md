# Sheetbase documentation

Agent-facing documentation. Open the page for the area you are changing.
Feature pages describe what an area owns, its non-obvious invariants, where
the code is and which tests prove it. Aspect pages cover a concern that
crosses features.

## Features and domains (16)

- [Analysis](features/analysis.md) — Saved analyses, charts, statistics, curve fitting and reports.
- [Assistant and agents](features/assistant.md) — Chat, cards, plans, undo, preferences and agent permissions.
- [Datasets](features/datasets.md) — Typed tables, schema versions, snapshots, measurement tables and intake.
- [Experiments](features/experiments.md) — Experiment parts, readiness, blockers, reviews and approvals.
- [Inventory and units](features/inventory.md) — Material stock, sample storage, the unit table and what a lab adds to it.
- [Lab edits](features/lab-edits.md) — Changing instruments, rooms, hoods, benches and repeating schedules after they are made.
- [Notebook](features/notebook.md) — Narrative blocks, comments, files, templates and protocol import.
- [People](features/people.md) — Members, invitations, groups, clients and the client portal.
- [Pipelines](features/pipelines.md) — Pipeline definitions, versions, starts, runs, connections and approvals.
- [Plates and instruments](features/plates.md) — Plate runs, assay setup, reader files, liquid handling and instruments.
- [Projects](features/projects.md) — Project containers, folders, access, phases, milestone templates, the Inbox and the audit log.
- [Publishing and ontology](features/publishing.md) — Publishing repositories, publications and ontology links.
- [Records](features/records.md) — Scientific records, models, fields, workflows and result views.
- [Sheets](features/sheets.md) — Sheet definitions and instances, composition, formulas and write-back.
- [Studies](features/studies.md) — Studies, their planner and study-level work.
- [Workspace](features/workspace.md) — Workspace setup, settings and backups.

## Aspects

- [API](aspects/api.md) — Token access, the allowlist, OpenAPI and the browser proxy.
- [Architecture](aspects/architecture.md) — The runtime planes, the canonical model and the invariants an agent must not break.
- [Assistant](aspects/assistant.md) — In-app chat, confirm cards, tools and permissions.
- [Data and evidence](aspects/data-and-evidence.md) — The durable objects, live versus pinned reads, and the acts that create evidence.
- [Design](aspects/design.md) — Visual language, tokens, shared components and the design workflow.
- [Events](aspects/events.md) — Canonical names, webhooks, SSE and pipeline triggers.
- [MCP](aspects/mcp.md) — The bounded tool surface, resource text and proposal path.
- [Operations](aspects/operations.md) — Deploy, environments, backups, recovery and readiness.
- [Product](aspects/product.md) — The user, the boundary and the assistive-AI rule.
- [Security](aspects/security.md) — Auth, RLS, tokens, secrets and attestation boundaries.
- [Testing](aspects/testing.md) — The test layers, the commands, and the isolation rules.
- [Workflow](aspects/workflow.md) — How an agent reviews, proposes and implements a change.

## Reference

- [Public API and MCP reference](api/external-api.md) — every allowlisted
  table and action.
- [Development](development/conventions.md) — setup, conventions, migrations,
  testing and component guidance.
- [Operations](operations/self-hosting.md) — run, configure, deploy, back up
  and recover an installation.
- [Trust](trust/README.md) — security, SSO and validation evidence.
- [Product](knowledge/PRODUCT.md) and [design](knowledge/DESIGN.md) — the
  durable product boundary and visual language.

## How this documentation is kept true

- `scripts/check-docs.mjs` fails when a feature has no page, appears on two
  pages, is missing from a page, or a local link is broken.
- `node scripts/generate-docs-index.mjs --check` fails when this index is
  stale. Regenerate it with `pnpm docs:generate`.
- A page describes its area; it does not restate operation or event lists
  that the declarations already carry.
