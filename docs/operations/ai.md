# AI providers, workspace policy and MCP

This page describes the AI layer added on top of the existing AI-01..03
substrate: real provider adapters, the workspace policy that bounds them, the
in-app assistant, and the MCP server that lets an external agent use the
canonical Sheetbase tools.

**No external provider is called by the test suite or by this change's
acceptance run.** The adapters are exercised with an injected `fetch` and
recorded response fixtures. The MCP server is exercised over loopback against
the local application and a disposable personal token. Live-provider quality,
latency and cost are therefore **unexercised** and must be measured before a
production claim.

## What is in place

| Layer               | Module                                                            | What it owns                                                                                                                             |
| ------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Provider adapters   | `src/lib/ai-providers/`                                           | OpenRouter, Anthropic Messages, generic OpenAI-compatible and local endpoints. Request/response mapping, usage and cost, bounded errors. |
| Deployment profiles | `src/lib/ai-providers/config.server.ts`                           | Parses `AI_PROVIDER_PROFILES`, resolves a profile's key from the server environment, refuses malformed profiles.                         |
| Workspace policy    | `api.workspace_settings.ai_*`, `src/lib/ai-settings.ts`           | Kill switch, selected profile, model role, cloud-egress consent, per-call token/cost limits, and AI access flags.                        |
| AI access flags     | `ai_feature_flags`, `src/lib/ai-feature-flags.ts`                 | Owner-controlled switches for the assistant, MCP reads, drafts, workflows and administration. They only reduce access.                   |
| Governed call       | `src/lib/ai-gateway.ts`, `src/lib/assistant.ts`                   | Allowlist, actor match, budgets, hash-only telemetry, grounded context, source projection. No writes.                                    |
| Assistant UI        | `src/components/assist/assistant-panel.tsx`                       | One global panel, a page-header entry point, a shell trigger and ⌘J.                                                                     |
| MCP                 | `src/lib/mcp/`, `src/routes/api/mcp.ts`                           | JSON-RPC 2.0 over Streamable HTTP (JSON responses), scoped tools, domain resources and prompts.                                          |
| Canonical read      | `src/lib/mcp/canonical-read.ts`                                   | Every external-allowlisted table, with its read scope, fixed columns, equality filters, paging and log redaction. See `mcp-coverage.md`. |
| Administration      | `src/lib/mcp/admin.ts`, `drizzle/0002_agent_admin_surface.sql`    | Personal-token admin reads plus one approval-gated workspace AI-settings change.                                                         |
| Skills              | `.agents/skills/sheetbase-domain`, `.agents/skills/sheetbase-mcp` | One domain description for coding agents; the MCP resources serve the same text.                                                         |

## Provider profiles

Profiles are deployment configuration, never user input and never secret. Each
profile names the environment variable that holds its key.

```json
{
  "profiles": [
    {
      "id": "openrouter-default",
      "label": "OpenRouter",
      "kind": "openrouter",
      "baseUrl": "https://openrouter.ai/api/v1",
      "model": "anthropic/claude-sonnet-4.5",
      "apiKeyEnv": "OPENROUTER_API_KEY",
      "pricing": {
        "inputMicrousdPerMillionTokens": 3000000,
        "outputMicrousdPerMillionTokens": 15000000
      },
      "maxOutputTokens": 4096
    },
    {
      "id": "claude",
      "label": "Anthropic",
      "kind": "anthropic",
      "baseUrl": "https://api.anthropic.com",
      "model": "claude-sonnet-4-5",
      "apiKeyEnv": "ANTHROPIC_API_KEY",
      "pricing": {
        "inputMicrousdPerMillionTokens": 3000000,
        "outputMicrousdPerMillionTokens": 15000000
      }
    },
    {
      "id": "local-ollama",
      "label": "Local Ollama",
      "kind": "local",
      "baseUrl": "http://127.0.0.1:11434/v1",
      "model": "llama3.1:8b",
      "pricing": {
        "inputMicrousdPerMillionTokens": 0,
        "outputMicrousdPerMillionTokens": 0
      }
    }
  ]
}
```

Rules enforced at parse time:

- cloud kinds (`openrouter`, `anthropic`, `openai-compatible`) require
  `https:` and an `apiKeyEnv`;
- `local` may use `http:` and needs no key;
- the base URL may not carry credentials, a query string or a fragment;
- ids are unique and lower-case kebab-case;
- pricing is integer micro-USD per million tokens. `0` is valid for a local
  model. The provider's reported usage is the authoritative cost; the profile
  rate is only the gateway's pre-call estimate.

`AI_PROVIDER_PROFILES` unset means no external provider is configured. The
assistant then uses the built-in deterministic model, which exercises the full
gateway policy path but is clearly labelled in the UI. It is not a live model.

## Workspace policy

A workspace owner sets the policy at **Settings → AI**:

- **Enable the assistant** — the workspace kill switch. Off means no assistant
  request is served, even if a provider is configured.
- **Provider profile** — a deployment profile, or the built-in model.
- **Model role** — `sheetbase-assist-1` or `sheetbase-summarise-1`. The
  gateway allowlist decides the role; the profile supplies the concrete model.
- **Cloud-egress consent** — required before a cloud profile can serve a
  request. The consent is stored on the workspace and audited with the settings
  change. In Settings → AI it reads "Allow sending data to outside AI
  services". Choosing an outside AI, or turning the assistant on while one is
  chosen, asks for it in a dialog and saves everything in one step; turning it
  off also turns the assistant off.
- Every control on the page saves the moment it changes (budget fields when
  you leave them). The toast offers Undo and a failed save puts the screen back.
- **Maximum tokens/cost per call** — the gateway rejects a call before it leaves
  the server if the estimated context cannot fit, and rejects it again if the
  provider reports more usage than the cap.

Provider keys stay in the deployment environment. The workspace row stores only
the profile id, the model role, the consent flag, the caps and the access flags.
A deployment that has not set the key for a selected profile reports
`key_missing` rather than falling back silently.

### AI access flags

The workspace row also carries six coarse access flags:

| Flag                | Default | What it gates                                                 |
| ------------------- | ------- | ------------------------------------------------------------- |
| `assistant`         | on      | The in-app assistant and its page entry points.               |
| `mcp_read`          | on      | MCP read and context tools.                                   |
| `mcp_draft`         | on      | MCP draft and mutate proposals (except administration).       |
| `mcp_workflow`      | off     | MCP agent workflow tools, which can auto-execute safe drafts. |
| `mcp_admin_read`    | off     | `sheetbase.admin.read`.                                       |
| `mcp_admin_propose` | off     | `sheetbase.workspace_ai_settings.update`.                     |

Flags are owner-controlled and human-session-only. They can only reduce what
scopes, workspace roles and RLS already allow; they never grant access. A flag
cannot turn AI on when `ai_enabled` is false. `mcp_workflow`, `mcp_admin_read`
and `mcp_admin_propose` default off because they can drive more consequential
surfaces; the first three preserve the existing assistant and MCP read/draft
behaviour.

The flags are stored as a validated JSON object in
`api.workspace_settings.ai_feature_flags` and changed with
`api.update_workspace_ai_feature_flags` from Settings → AI. The existing
`workspace_settings` change-event trigger records the update. An agent token
cannot change them: the RPC requires a live browser session and the owner
capability.

## MCP

`POST /api/mcp` speaks MCP protocol `2025-06-18` and returns JSON responses.
It does not offer a server-initiated SSE stream, so `GET` is refused.

Authentication is an existing personal or service credential:

```
Authorization: Bearer sb_<prefix>_<secret>
```

The same `verifyCredential` function that serves `/api/token` validates the
credential: revocation, expiry, personal-token membership and rate limiting are
identical. A personal token acts as its creating member under member RLS; a
service token acts as the workspace service identity.

Discovery is scope-filtered:

- read tools need their own read scope (`datasets:read`, `sheets:read`,
  `projects:read`, `models:read`);
- draft tools need `agent_operations:write` **and** the operation's own write
  scope (`schema:write`, `pipelines:write`, `datasets:write`, `projects:write`,
  `sheets:write`, `models:write` or `admin:write`);
- every tool also needs its workspace AI access flag (`mcp_read`, `mcp_draft`,
  `mcp_workflow`, `mcp_admin_read` or `mcp_admin_propose`); a flag can only hide
  a tool the scopes already allow;
- the admin read tool needs `admin:read` on a personal token, an owner, admin or
  steward role, and `mcp_admin_read`;
- a token that lacks the write scope is not shown the tool, and a direct call is
  refused before the proposal RPC. This is deliberate: the proposal RPC can
  auto-execute a safe draft under the acting person's capabilities, so an
  `agent_operations:write`-only token must not reach it.

Tools are the existing AUTO-PLUS-01 catalogue plus a read-only context tool
(`sheetbase.context.assemble`) and a canonical read tool
(`sheetbase.canonical.read`). The canonical read covers every table in the
external allowlist with the same read scope and RLS; it projects fixed columns,
allows equality filters, caps each page and redacts connection strings and
secret-shaped values from logs. See [MCP coverage](./mcp-coverage.md).

Drafts and mutations go through `propose_agent_operation`; there is no direct
table write and no arbitrary RPC. `sheetbase.notebook_block.insert` adds the
existing `notebook_block.insert` operation kind to MCP: it proposes one block
through `api.insert_block`, records the record's current `structureVersion` as
`expectedRevision`, and is always `human_required`. Record creation, record
custom-field updates, Sheet Instance creation and protocol-template
instantiation are exposed the same way through their existing canonical RPCs.
Approval, execution,
submission, signing, publication and workflow resume stay human-only.

### Administration reads and the one approved change

A **personal** token with `admin:read` also sees
`sheetbase.admin.read`. It returns bounded metadata for one of nine resources:
`workspace`, `members`, `credentials`, `connectors`, `pipeline_runs`, `files`,
`comments`, `audit` and `usage`. The handler first calls
`workspace_members_list` and requires the caller to be an owner, admin or
steward; PostgreSQL RLS still bounds every table. Credential metadata is
owner-only and the RPC never returns a secret or hash. Comments require a
`recordId`. Service tokens never see the admin tool.

`sheetbase.workspace_ai_settings.update` is the first administration change an
agent may propose. It requires both `agent_operations:write` and `admin:write`,
targets the caller's own workspace, and produces a `human_required` proposal.
A policy cannot delegate it: the evaluation path returns `human_required` for
this kind before any policy lookup. Approval and execution require a live
browser session (the JWT carries `session_id`), so a personal or service token
cannot approve or execute it even if it proposed the change. Only a workspace
owner can approve or execute; execution calls
`api.update_workspace_ai_settings`, which re-checks the owner capability and the
session claim. The existing agent-operations screen renders the proposal,
preview, impact and provenance and is the approval surface.

Domain knowledge is served as `sheetbase://domain/*` resources and as
`sheetbase.*` prompts. The single source is `src/lib/ai-knowledge.ts`; the
`.agents/skills/sheetbase-domain` and `.agents/skills/sheetbase-mcp` skills
point at the same text so a coding agent, a hosted MCP client and the in-app
assistant cannot drift.

## Security and privacy

- Prompts, responses and keys are never logged. The gateway logs a prompt hash,
  character count, estimated/actual tokens and cost, citation ids and the actor.
- `redact()` strips secret-shaped keys; the opt-in debug excerpt is capped and
  scrubbed, and is for local reproduction only.
- Provider errors carry the HTTP status, never the response body, because an
  upstream error can echo the prompt.
- Provider requests disable redirects and cache, and have a timeout. There are
  no retries: a retry can double spend.
- Cloud egress is per workspace and explicit. Files are not part of the context
  envelope; dataset row sampling is off unless a caller asks for it and the
  budget allows.
- AI output is labelled and cited. It never signs, approves, submits or
  executes. The assistant panel has no write action.
- Administration reads are personal-token only, role-gated and metadata-only.
  Credential reads return no secret or hash; file reads return no text; pipeline
  reads return no parameters or results. A service token cannot use the surface.
- AI access flags can only reduce access. They are human-owned; an agent token
  cannot change them, and a flag never substitutes for a scope or role.
- The one administration change is always `human_required`. A policy cannot
  delegate it, and only a live owner browser session can approve or execute it.

## Evidence in this change

- `src/lib/ai-providers.test.ts` — profile validation and the four
  request/response contracts with an injected `fetch`; no network.
- `src/lib/mcp/handler.test.ts` — protocol, scope-filtered discovery, read
  mapping, draft wrapping, under-scoped refusal, resources and prompts, plus
  the admin read tool and the workspace AI access flags: personal-token
  discovery, service-token exclusion, member-role denial, owner-only credential
  metadata, the `admin:write` gate and flag-off refusals.
- `src/lib/ai-feature-flags.test.ts` — defaults, partial/malformed resolution,
  strict update payloads and the settings-row read.
- `src/lib/mcp/canonical-read.test.ts` — every external-allowlisted table is
  covered exactly once, plus page caps, filter validation, log paging and
  redaction. `src/lib/mcp/handler.test.ts` covers scope/flag refusal and
  service-token access.
- `src/lib/assistant.test.ts` — policy, grounding, no-write, provider injection,
  budget rejection.
- `src/lib/ai-context.test.ts` — the existing context contract, plus dataset
  titles now use the dataset name rather than its UUID and schema lines carry
  each field id, so sampled rows keyed by field id are interpretable.
- `tests/browser/ai-assistant.test.ts` — owner enables the assistant, asks from
  a dataset page, sees the cited source, and the dataset revision is unchanged;
  the kill-switch state is shown from the page-header entry point.
- A clean-database replay applied four migrations, confirmed the AI flag
  column/check/RPC, and exercised flag defaults, owner updates, token refusal
  and shape rejection.
- A live local example exercised the real HTTP and UI path: a personal token
  called `initialize`, `tools/list` and `sheetbase.admin.read` over
  `POST /api/mcp`; the same token created a `human_required` AI-settings
  proposal; the design owner approved and executed it in the agent-operations
  screen; the database showed the new value and both actor ids. The token was
  then revoked and the API returned `401`. The owner also toggled an access
  flag off and back on in Settings → AI; the page showed the saved state and
  the database persisted it.
- A loopback MCP probe (not committed) recorded: unauthenticated `401`,
  `initialize` `200` with protocol `2025-06-18`, a `datasets:read` token seeing
  only the context and dataset read tools, two of eighteen dataset rows read,
  and an under-scoped draft refused with
  `This credential lacks the write scope required to propose this operation: pipelines:write.`

## Known limits

- **No live provider call has been made.** Adapter behaviour against a real
  OpenRouter, Anthropic, OpenAI or local endpoint is unverified. Recorded
  fixtures prove the mapping, not the vendor's current API.
- BYO workspace keys are not implemented. Profiles are deployment-owned; key
  custody is the deployment operator's.
- MCP uses bearer credentials, not OAuth 2.1 discovery. A hosted connector that
  requires dynamic client registration needs that additional slice.
- AI access flags are a coarse, six-key workspace switch stored in one JSONB
  row. There is no per-tool flag, no scheduled rollout and no separate flag
  history beyond the workspace-settings change event.
- The administration surface has one writable operation:
  `workspace_ai_settings.update`. Member, invitation, connector, schedule and
  credential administration remain human-only. Each future operation must add
  its own contract, capability and execution branch; the wrapper deliberately
  rejects an unknown administration kind rather than falling through to the
  scientific path.
- There is no streaming, no retry, no embeddings index and no monthly budget
  counter. Per-call caps are enforced; cumulative spend is visible in metrics
  but not blocked.
- The built-in deterministic model is a fixture. It demonstrates the pipeline,
  not answer quality.

## Search by meaning and literature

Off by default. A workspace owner turns it on in Settings, AI and chooses an
embeddings model from the deployment's profiles (`embeddingModel` on a profile
in `AI_PROVIDER_PROFILES`). A model on your own server needs no consent; a
cloud model also needs the workspace's cloud consent, because text leaves the
server. Vectors are 1024 numbers (a narrower model is padded, a wider one projected down, so any embedding model works) kept in `api.search_embeddings` (pgvector)
and are visible only where the underlying document is visible. Changing the
model clears the vectors and they are rebuilt in the background (about a
minute between sweeps). The database image must include pgvector: use
`docker/db`. Literature search sends only a short phrase to Europe PMC,
PubMed or OpenAlex and is a separate owner switch; `OPENALEX_API_KEY` and
`OPENALEX_MAILTO` are optional.

## Daily live check

`.github/workflows/assistant-check.yml` runs `scripts/check-live-assistant.mjs`
every morning. It asks the assistant on https://sheetbase.dev one short question
and fails the run (GitHub emails watchers) when no answer comes back. When the
provider answers 401 or 403 the assistant says its key was rejected, and 402
means the provider account is out of credit.
