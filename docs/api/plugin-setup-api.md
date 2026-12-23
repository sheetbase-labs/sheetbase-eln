# Plugin setup API

A plugin can bring its own lab setup: term lists, sheet layouts, record types
with their fields and rules, record workflows, notebook templates and pipelines.
It carries them in `setup.json` at the root of the package, in the same
`sheetbase-setup` format the [setup file](setup-file-api.md) uses, so one format
and one set of rules covers both.

Installing or updating a plugin never applies its setup. An administrator sees
what it would do in this workspace and chooses item by item:

- New items are created. Items that differ from what the lab already has are
  left alone unless the administrator chooses to take them.
- Nothing is deleted, a field never changes type, and each item stands alone:
  one that fails does not stop the others.
- A record type is saved as a draft version when the lab needs its publication
  approved. The existing approval steps still apply.
- Removing the plugin leaves everything its setup added in place. The record
  types, templates and term lists belong to the lab, and so does the data in
  them.
- An update compares the new version's setup with the lab, so the administrator
  sees what changed since last time. Anything the lab edited itself shows as a
  difference and is kept unless they choose the plugin's version.

Everything here needs the right to manage plugins and to edit record types and
sheets (owners and admins). A token acts as the person it belongs to.

| Operation              | Scope         | Does                                                            |
| ---------------------- | ------------- | --------------------------------------------------------------- |
| `list_plugin_setups`   | `admin:read`  | Installed plugins that bring a setup, and where each one stands |
| `preview_plugin_setup` | `admin:read`  | Compares one plugin's setup with this workspace                 |
| `apply_plugin_setup`   | `admin:write` | Applies it, as far as the decisions allow                       |

`list_plugin_setups` gives, for each plugin, `state`: `new` (nobody has looked at
it), `reviewed` (the administrator applied or skipped this version of the setup)
or `changed` (the plugin was updated and its setup differs from the last one
reviewed), with `items`, `appliedVersion` and `appliedAt`.

`preview_plugin_setup(p_extension_id)` returns that entry plus `preview`, exactly
as `preview_lab_setup_import` returns it: each item is `create`, `same`,
`conflict`, `pending` or `blocked`, with the `choices` that may be made.

`apply_plugin_setup(p_extension_id, p_decisions)` takes the same `decisions` as
`apply_lab_setup_import` (`{"recordTypes/cell_line": "update"}`) and returns
`{ counts, items }`. It sends `extension.setup.applied` with `extensionKey`,
`version` and `counts`; the items that changed send their own events as well.

## In the app

Settings, Workspace, Plugins. Adding a plugin that has a setup shows what it
brings and how that compares with the lab before anything is added; after the
plugin is added the same list opens with a choice for each item. A plugin whose
setup has not been looked at, or changed in an update, shows **Setup to review**
or **Setup changed**; the row menu has **Review setup**.

The assistant lists plugins with a setup, previews one and proposes adding it as
a confirm card that takes only what is new.

## Writing one

Export your own lab's setup from Settings, Setup file, trim it to what the
plugin needs, and save it as `setup.json` beside `plugin.json`. Every item needs
a stable `key`: it is how an update recognises an item it brought before. The
package check refuses a `setup.json` that is not a `sheetbase-setup` document at
format version 1, repeats a key, or has nothing in it.
