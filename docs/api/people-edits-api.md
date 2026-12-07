# Comments and groups: edit, delete, rename

Change your own comments and rename groups with a token, from the assistant,
over MCP, in pipelines and through webhooks. See [lab-api.md](lab-api.md) for
scopes and how tokens work, and [people-api.md](people-api.md) for groups.

- Actions need `lab:write` and run as the person a personal token belongs to.
  Only the author can change a comment; the author or a workspace
  administrator can delete one.
- A deleted comment keeps its place: `comments` rows carry `deleted_at` and
  `deleted_by_user_id`, the words become "This comment was deleted.", and its
  replies stay. A changed comment carries `edited_at`.
- Over MCP the actions run through `sheetbase.lab.act`.
- Webhook events: `comment.edited`, `comment.deleted`,
  `workspace.group.renamed`. A pipeline can start on any of them.

### `edit_comment`

Change a comment you wrote

Replaces the words of a comment. Only the person who wrote it can; the comment shows as edited. Returns the comment. Sends `comment.edited`.

Scope: `lab:write`. Returns `json`.

| Parameter      | Type   | Required | Notes                          |
| -------------- | ------ | -------- | ------------------------------ |
| `p_comment_id` | uuid   | yes      |                                |
| `p_body`       | text   | yes      |                                |
| `p_mentions`   | text[] | no       | People to notify, as user ids. |

Events:

- `comment.edited`: A comment was edited.

### `delete_comment`

Delete a comment

Replaces a comment with "This comment was deleted." so replies under it still read. The person who wrote it or a workspace administrator can. Sends `comment.deleted`.

Scope: `lab:write`. Returns `json`.

| Parameter      | Type | Required | Notes |
| -------------- | ---- | -------- | ----- |
| `p_comment_id` | uuid | yes      |       |

Events:

- `comment.deleted`: A comment was deleted.

### `rename_workspace_group`

Rename a group

Gives a group a new name; its members and the access it gives stay. Needs members access. Returns the group. Sends `workspace.group.renamed`.

Scope: `lab:write`. Returns `row:workspace_groups`.

| Parameter    | Type | Required | Notes |
| ------------ | ---- | -------- | ----- |
| `p_group_id` | uuid | yes      |       |
| `p_name`     | text | yes      |       |

Events:

- `workspace.group.renamed`: A group was renamed.
