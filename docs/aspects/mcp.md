---
title: MCP
description: The bounded tool surface, resource text and proposal path.
---

# MCP

Sheetbase serves MCP at `POST /api/mcp`, authenticated by a personal or service
credential. The credential's workspace and scopes bound discovery and calls.

## What a client sees

- `tools/list` returns only what the token's scopes and the workspace AI flags
  allow. Reads come from the canonical allowlist; actions run through
  `sheetbase.lab.act` or a catalogue tool.
- `resources/list` serves the domain text at `sheetbase://domain/*`. Its source
  is `src/lib/ai-knowledge.ts`, not a second copy.
- `prompts/list` serves the ready-made explanation, summary, schema, review and
  search prompts.

Tool names and scopes are declared in `src/lib/agent-tool-catalogue.ts`,
`src/lib/lab-api-surface.ts` and the feature operations; do not keep a parallel
list in prose.

## Proposal path

Draft and mutate tools never write. They call `propose_agent_operation` and
return a proposal. Approval, execution, submission, publication and policy
changes are human-session acts; signing and one-time secrets are never exposed.

Pass `_meta.idempotencyKey` so a retry returns the same proposal, and the client
and model provenance fields so it records the real origin. A proposal is not an
applied change; say "proposed".

## Checks

- `src/lib/mcp/handler.test.ts` — protocol handler with a fake client.
- `tests/api/` — the HTTP route against the real stack.
- `src/lib/agent-tool-catalogue.test.ts` — catalogue names and scopes.
