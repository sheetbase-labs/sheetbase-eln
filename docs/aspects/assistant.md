---
title: Assistant
description: In-app chat, confirm cards, tools and permissions.
---

# Assistant

The assistant reads with tools, proposes writes as confirm cards, and never
writes on its own. A card is approved by the person, then run as them.

## Surface

- Feature declarations name read tools, proposal tools and card actions.
- `src/lib/agent-tool-catalogue.ts` is the tool vocabulary; the gateway allows
  only what a request needs.
- The server half of a feature (`assistant.server.ts`) answers reads and
  proposes writes; the browser half (`assistant.ts`) runs an approved card.
- Card words live in the copy catalogue under `features.<name>.cards.*` and are
  checked for `apply`, `applying` and `applied`.

## Permissions

Agent permissions are per action: Auto, Ask or Never. The database still
enforces RLS and capabilities. A policy can reduce what a person may do; it
cannot grant more. Consequential acts stay human-only.

## Checks

- `src/features/features.test.ts` — every folder is in the generated indexes,
  operations reach the registry, and every card has its words.
- `src/lib/agent-tool-catalogue.test.ts` — tool names and scopes.
- `src/lib/agent-operations.test.ts` and the assistant tests — proposal and
  approval boundaries.
- `tests/browser/` — the chat and card journeys.
