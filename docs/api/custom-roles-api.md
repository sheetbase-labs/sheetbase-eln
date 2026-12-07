# Custom roles

Make roles of your own with a token, from the assistant, over MCP, in pipelines
and through webhooks. See [lab-api.md](lab-api.md) for scopes and how tokens
work, and [people-api.md](people-api.md) for members and built-in roles.

- Actions need `lab:write` and a workspace admin: only the owner makes,
  renames, deletes or hands out custom roles.
- A custom role starts from a built-in role (`admin`, `steward`, `member`,
  `scientist`, `analyst`, `reviewer` or `viewer`). A person who holds it keeps
  that built-in role as their `role`, so everything that follows the built-in
  role works the same. What the custom role changes is what the Roles page
  decides: the settings areas they can open and the kinds of work they can do.
- Set those with `set_settings_access` using the role `custom:<id>`, with the
  `area` a settings area or `work_<kind>`. Where nothing is set for the custom
  role, the built-in role's choice applies.
- A custom role cannot be deleted while anyone holds it. Changing someone's
  built-in role, by hand, by SCIM or by sign-in groups, takes the custom role
  off them.
- Over MCP the actions run through `sheetbase.lab.act`. Read the roles from the
  `custom_roles` table, and who holds them from `workspace_memberships`
  (`custom_role_id`).
- Webhook events: `custom_role.created`, `custom_role.updated`,
  `custom_role.deleted`, `member.custom_role_changed`. A pipeline can start on
  any of them.

### `create_custom_role`

Make a custom role

Makes a role that starts from a built-in one (`admin`, `steward`, `member`, `scientist`, `analyst`, `reviewer` or `viewer`). Set what it can open and do with `set_settings_access` under the role `custom:<id>`. Needs a workspace admin. Returns the role. Sends `custom_role.created`.

Scope: `lab:write`. Returns `row:custom_roles`.

| Parameter       | Type | Required | Notes |
| --------------- | ---- | -------- | ----- |
| `p_name`        | text | yes      |       |
| `p_base_role`   | text | yes      |       |
| `p_description` | text | no       |       |

Events:

- `custom_role.created`: A custom role was made.

### `update_custom_role`

Rename a custom role or change its description

Gives a custom role a new name or description. What it can do stays. Needs a workspace admin. Returns the role. Sends `custom_role.updated`.

Scope: `lab:write`. Returns `row:custom_roles`.

| Parameter       | Type | Required | Notes |
| --------------- | ---- | -------- | ----- |
| `p_role_id`     | uuid | yes      |       |
| `p_name`        | text | no       |       |
| `p_description` | text | no       |       |

Events:

- `custom_role.updated`: A custom role was changed.

### `delete_custom_role`

Delete a custom role

Deletes a custom role and what was set for it. Refused while anyone still holds it. Needs a workspace admin. Sends `custom_role.deleted`.

Scope: `lab:write`. Returns `json`.

| Parameter   | Type | Required | Notes |
| ----------- | ---- | -------- | ----- |
| `p_role_id` | uuid | yes      |       |

Events:

- `custom_role.deleted`: A custom role was deleted.

### `assign_custom_role`

Give someone a custom role, or take it away

Gives a member a custom role; their built-in role becomes the role it starts from. Leave the role out to take the custom role away and keep the built-in one. Needs a workspace admin. Returns the membership. Sends `member.custom_role_changed`.

Scope: `lab:write`. Returns `row:workspace_memberships`.

| Parameter          | Type | Required | Notes |
| ------------------ | ---- | -------- | ----- |
| `p_user_id`        | text | yes      |       |
| `p_custom_role_id` | uuid | no       |       |

Events:

- `member.custom_role_changed`: Someone was given a custom role, or lost one.
