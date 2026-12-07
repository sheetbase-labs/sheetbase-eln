# Parsers and connectors: retire and delete

Take an old parser out of use, delete a parser or a connector you no longer
need, with a token, from the assistant, over MCP, in pipelines and through
webhooks. See [lab-api.md](lab-api.md) for scopes and how tokens work, and
[instrument-data-api.md](instrument-data-api.md) for parsers and connectors.

- Actions need `lab:write` and run as the person a personal token belongs to.
- A retired parser version keeps its approval and is never picked for a new
  import. A parser that files were imported with, and a built-in reader, cannot
  be deleted: retire its versions instead.
- A connector that data was imported through cannot be deleted: archive it.
  Deleting one also deletes its runs and stored secrets.
- Over MCP the actions run through `sheetbase.lab.act`.
- Webhook events: `parser.version.retired`, `parser.deleted`,
  `connector.deleted`. A pipeline can start on any of them.

### `retire_parser_version`

Retire a parser version

Takes a parser version out of use. It keeps its approval so past imports stay explainable, and is never picked for a new import. Needs permission to approve parsers. Returns the version. Sends `parser.version.retired`.

Scope: `lab:write`. Returns `row:parser_versions`.

| Parameter             | Type | Required | Notes |
| --------------------- | ---- | -------- | ----- |
| `p_parser_version_id` | uuid | yes      |       |

Events:

- `parser.version.retired`: A parser version was retired.

### `delete_parser`

Delete a parser

Deletes a parser you added and every version of it. Refused for the built-in readers and for any parser that files were imported with. Needs permission to approve parsers. Sends `parser.deleted`.

Scope: `lab:write`. Returns `json`.

| Parameter     | Type | Required | Notes |
| ------------- | ---- | -------- | ----- |
| `p_parser_id` | uuid | yes      |       |

Events:

- `parser.deleted`: A parser was deleted.

### `delete_connector`

Delete a connector

Deletes a connector with its runs and sealed secrets. Refused when data was imported through it; archive it instead. Needs integrations access. Sends `connector.deleted`.

Scope: `lab:write`. Returns `json`.

| Parameter        | Type | Required | Notes |
| ---------------- | ---- | -------- | ----- |
| `p_workspace_id` | uuid | yes      |       |
| `p_connector_id` | uuid | yes      |       |

Events:

- `connector.deleted`: A connector was deleted.
