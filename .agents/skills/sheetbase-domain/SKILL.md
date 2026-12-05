---
name: sheetbase-domain
description: Orient before reading, explaining or proposing a change to a Sheetbase notebook, sheet, dataset, record or analysis.
---

# Sheetbase Domain

The canonical description is `src/lib/ai-knowledge.ts`. The MCP server serves it
verbatim at `sheetbase://domain/*` (`core-model`, `scientific-workflow`,
`data-and-analysis`, `permissions`, `assistant-rules`). Read the relevant
resource or that file; do not maintain a second description here. Object
semantics are in `docs/knowledge/product/core-concepts.md`, architecture in
`docs/knowledge/architecture/`, and the product boundary in
`docs/knowledge/PRODUCT.md`.

What an agent must not get wrong:

- **Identity.** Stable UUIDs are identity. Names, folder placement and row
  positions are not. Never resolve an object by name when a UUID is available.
- **Live versus pinned.** A live read reflects current state; a Dataset Version
  or frozen analysis reflects immutable state. State which one you used and
  never mix them in one claim.
- **Evidence.** An edit changes a draft; a submission freezes a revision; a
  signature attests to that revision; a correction after signature is an
  amendment. These are different acts.
- **Authority.** PostgreSQL row-level security decides access, not the UI. A
  read that returns nothing may mean "not visible"; say "not available" rather
  than guessing.
- **Writes.** Read with the canonical tools, propose a draft with
  `propose_agent_operation`, and let a person approve or execute consequential
  work. There is no arbitrary RPC, private database access, UI automation or
  agent signing.
- **Output.** Cite the stable id and version pin. Mark uncertainty; never invent
  a unit or value. Never claim to have written, signed, approved, submitted or
  executed anything. Do not reproduce secrets, tokens, session ids or full file
  contents.
