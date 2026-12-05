---
title: Assistant and agents
description: Chat, cards, plans, undo, preferences and agent permissions.
search:
  tags:
    - assistant-conversations
    - ai-preferences
    - ai-undo
    - plans
    - contract-cards
    - agent-policies
---

# Assistant and agents

The assistant reads with tools and proposes writes as confirm cards. A person
approves a card; the card then runs as them. Plans group cards that run in
order. Undo reverses an approved card or plan.

## Invariants

- A card is a proposal, not a write. Nothing happens until a person confirms.
- Agent permissions are per action: Auto, Ask or Never. A policy can reduce what
  a person may do; it cannot grant more. RLS still decides every row.
- Signing, approving, submitting, publishing, releasing a sample and one-time
  secrets are never available to a token or an agent.
- Undo is a compensating change with its own audit trail, not a deletion of
  history.
- Preferences are standing notes the person can see and change; they do not
  silently change a permission.
- A plan is several proposals approved together; each step still runs through
  the same operation and capability checks.

## Where the code is

- `src/features/assistant-conversations/`, `ai-preferences/`, `ai-undo/`,
  `plans/`, `contract-cards/`, `agent-policies/`.
- `src/lib/agent-tool-catalogue.ts`, `src/lib/assistant-*`,
  `src/lib/agent-operations*`.
- `src/routes` assistant screens and the Agent page.

## Tests

- `src/lib/agent-tool-catalogue.test.ts`, `agent-operations.test.ts`,
  `assistant-*` tests.
- `src/features/features.test.ts` for card words and dispatch.
- Browser chat and card journeys.

## Read next

- [MCP](../aspects/mcp.md) for the same tools over a token.
- [Assistant aspect](../aspects/assistant.md) for the surface rules.
