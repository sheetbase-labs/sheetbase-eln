# Plugin store API

Each plugin has a store for small pieces of data it keeps for the whole lab: a
setting it chose, a counter, a cursor, the last answer of a service. It is shared
across the workspace, not kept in one person's browser.

| What             | MCP and assistant               | Python SDK                                  | Needs       |
| ---------------- | ------------------------------- | ------------------------------------------- | ----------- |
| Read one or list | `sheetbase.plugin_store.read`   | `client.canonical.read("plugin_store")`     | `lab:read`  |
| Set a value      | `sheetbase.plugin_store.set`    | `client.rpc.set_plugin_store_value(...)`    | `lab:write` |
| Remove a value   | `sheetbase.plugin_store.delete` | `client.rpc.delete_plugin_store_value(...)` | `lab:write` |

The two actions are `set_plugin_store_value` and `delete_plugin_store_value`; the
table is `plugin_store`.

In the assistant a read is an answer and each write is a confirm card showing the
value before and after. The actions are also on `POST /api/db/rpc/<action>`, in
pipelines as actions, and the table `plugin_store` is readable on the table API.
Over `sheetbase.lab.act` a value must be an object or a list; in a plugin's own
calls it can be any JSON.

## From a plugin

A plugin calls `sheetbase.store.get`, `.list`, `.set` and `.delete` (see the
[plugin reference](plugin-reference.md)); in Python,
`from sheetbase_plugin import store`. They need no permission in `plugin.json`.
Sheetbase fills in whose store it is from the plugin that is calling, so a plugin
can only reach its own keys. A reaction keeps data by answering with `store`.

## Rules

- A value is at most 64 KB. A plugin keeps at most 1,000 keys and 5 MB per
  workspace. Past a limit the write is refused with a message that says which.
- Setting the same value again changes nothing and sends no event, so a retry is
  safe. `expected_version` makes a set a compare-and-set (`0` means only if
  nothing is there); a stale version is refused (`40001`).
- Everyone in the lab can read the store, like other lab data. Anyone who can
  write can set a value; nobody gets more access through it. A plugin that is
  installed but switched off cannot be written to.
- The table has a `workspace_id`, so workspace exports and backups carry it, and
  a restore brings it back.
- **Removing a plugin removes what it stored.** Upgrading it keeps the store.
  Take an export first if you want a copy; the Remove dialog says so.
- A plugin's own writes through the store need no confirmation: they touch only
  the plugin's private data, never lab records, and are audited as done through
  the plugin. Changes to lab records still follow the agent permissions.

## Events

`plugin_store.set` and `plugin_store.deleted` go to webhooks, pipelines and the
change feed with `plugin`, `key`, `version` and `size_bytes` (not the value).
Plugins do not react to them. See the [event reference](event-reference.md).
