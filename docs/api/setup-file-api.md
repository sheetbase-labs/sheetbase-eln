# Setup file API

A lab's setup is what it built on top of Sheetbase: sheet layouts, record types
with their fields, rules and link rules, record workflows, notebook templates
and pipelines. The setup file carries that setup from one workspace or install
to another, keeps a copy of it, and is the format plugins use to bring their own
setup.

The file never holds lab data (records, samples, files, results), people,
secrets, connections or anything signed. Importing never deletes, never changes
the type of a field, and never overwrites without the admin choosing it.

Everything here needs the right to edit record types and sheets (owners and
admins). A token acts as the person it belongs to.

| Operation                  | Scope          | Does                                                      |
| -------------------------- | -------------- | --------------------------------------------------------- |
| `export_lab_setup`         | `schema:read`  | Returns the setup document. Changes nothing.              |
| `preview_lab_setup_import` | `schema:read`  | Compares a document with this workspace. Changes nothing. |
| `apply_lab_setup_import`   | `schema:write` | Imports a document, as far as the decisions allow.        |

Settings, Setup file does the same for a person: Export downloads the file,
Import reads one, shows the preview and imports on a button. The assistant
reads an attached setup file, previews it and proposes the import as a confirm
card. `apply_lab_setup_import` sends `lab_setup.imported`.

## The format

The format is named `sheetbase-setup` and versioned with an integer,
`formatVersion`. It is JSON, readable and diff-friendly: items are sorted by
`key`, and a field in a record type keeps its order.

```json
{
  "format": "sheetbase-setup",
  "formatVersion": 1,
  "exportedAt": "2026-12-23T15:21:12Z",
  "source": { "name": "Process Development" },
  "contents": {
    "sheetLayouts": [ … ],
    "recordTypes":  [ … ],
    "workflows":    [ … ],
    "templates":    [ … ],
    "pipelines":    [ … ]
  }
}
```

- **Named by key.** Every item has a `key` (lower case letters, digits and `_`)
  that never changes, never a database id. An item in the file is "the same
  item" as the one in the workspace with the same key in the same section.
  Things an item refers to are named the same way: a record type's `parent`, a
  template placement's `layout`, a pipeline's connection key.
- **Readable.** Names, labels and descriptions are the words people see.
  Anything that is only a default is left out of the file.
- **Versioned.** A reader refuses a file whose `formatVersion` is higher than it
  knows ("update Sheetbase to read it"). A later version only adds: a reader may
  ignore a member or a section it does not know, and a missing section means
  "nothing to say about it", never "delete it". Sections can be left out of a
  file, and `export_lab_setup` can ask for some only (`p_sections`).
- **Safe to apply twice.** Importing a file into the workspace it came from, or
  importing it twice, changes nothing the second time: every item is `same`.

### Sections

| Section        | Item                                                                                                                                                                       |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `termLists`    | `key`, `label`, `description`, `terms`: `{ key, label, description, ontology?: { source, id, uri, label } }`. Archived lists and retired terms are left out.               |
| `sheetLayouts` | `key`, `name`, `description`, `configuration` (the newest published version).                                                                                              |
| `recordTypes`  | `key`, `name`, `prefix`, `description`, `parent`, `registry`, `fields`, `rules`, `links`. A built-in kind that has extra fields is `{ "key", "builtIn": true, "fields" }`. |
| `workflows`    | `key` (a record kind, or `_default` for the workspace default), `statuses`, `needsReview`, `needsSignature`, `reasonWhenBackwards`, `requiredFields`, `movedBy`.           |
| `templates`    | `key`, `name`, `description`, `configuration`. A sheet placement names its layout: `"layout": "<sheetLayouts key>"`.                                                       |
| `pipelines`    | `key`, `name`, `description`, `configuration`. The people to ask and the notification subscription of a step are left out.                                                 |

A record type's field is `name`, `label`, `type` (`text`, `integer`, `decimal`,
`boolean`, `date`, `timestamp`, `category` or `reference`), `required`,
`description`, `section`, `unit`, `quantity`, `validation`, `default`,
`cardinality`, `showInList`, `askOnCreate`, `relationship` and, for a category,
`options` (`{ key, label }`). A rule is `name`, `fields`, `condition`, `effect`
(`warn` or `block`) and `message`; a link is `type`, `target` (a record type
key), `min`, `max` and `label`; `registry` is `keyFields`, `sequenceField` and
`lotKind`.

### Term lists

A field that uses a shared list says `"termList": "<key>"` in place of
`options`. A list is applied by key: a new key creates the list with its terms;
an existing key only gains the terms the lab lacks. Existing term names, links
to public terms and the lab's own extra terms are never changed or removed
(they show as `keep` in the preview). Lists come first in the file's order, so
fields that name one find it.

## Preview

`preview_lab_setup_import` returns `{ ok, problem, items, counts }`. Each item
is `{ section, key, label, action, changes, choices, note }`.

| `action`   | Means                                                                                                  | `choices`        |
| ---------- | ------------------------------------------------------------------------------------------------------ | ---------------- |
| `create`   | The workspace has no item with this key.                                                               | `create`, `skip` |
| `same`     | Already identical.                                                                                     | none             |
| `conflict` | The workspace has it and it differs; `changes` lists how.                                              | see below        |
| `pending`  | The record type is here as a draft, waiting to be published.                                           | `skip`           |
| `blocked`  | It can't be added here; `note` says why (a built-in key, a prefix in use, a missing parent or layout). | `skip`           |

Each change is `{ path, mine, theirs, effect }`. The `effect` of taking the
file is `add` (new; nothing is replaced), `update` (a label, description or
placement changes), `keep` (an import never changes it: a field's type, unit,
checks, and what a record type is called), `replace` (a workflow's statuses and
rules are replaced; records in a status that no longer exists move to a status
of the same category) or `newVersion` (a layout, template or pipeline gets a new
version; older versions stay).

For a differing record type the choices are `add` (only what is missing),
`update` (what is missing, plus labels, descriptions and placement of fields it
has) and `skip`. A differing workflow, layout, template or pipeline has `update`
and `skip`. Nothing is taken unless chosen: a differing item is `skip` unless
`p_decisions` says otherwise.

## Apply

`apply_lab_setup_import(p_setup, p_decisions)`. `p_decisions` maps
`"<section>/<key>"` to a choice, such as `{"recordTypes/cell_line": "update"}`.
New items are created without a decision; differing items are left alone
without one. The result is `{ counts, items }`; each item has a `status`
(`created`, `updated`, `same`, `skipped`, `pending`, `blocked` or `failed`) and
a `message`.

- Each item stands alone: one that fails is reported and does not stop the
  others, and what it did is undone.
- Sections apply in dependency order: sheet layouts, record types, workflows,
  templates, pipelines. Link rules wait until every record type of the file
  exists.
- A record type arrives as a published version when the workspace allows it. A
  record type's publication needs approval, so it usually arrives as a **draft
  version**; submit it for approval from Record types, then import again to add
  its rules and registry settings.
- A pipeline arrives as a **draft version**; publishing follows the workspace's
  approval rules. A pipeline that needs something this workspace has not set up
  (a webhook destination, people to ask) is filled in as far as it can be and
  the preview says what is left. Python code travels in the file and arrives as
  a draft; see Pipelines below.
- Importing needs the same rights as making the change by hand, so a workflow
  change that takes review or signatures away from a regulated lab is refused as
  it is in Settings.

## Plugins

A plugin that brings its own setup ships a `sheetbase-setup` document as
`setup.json` in its package. It is previewed and applied with the same two
functions (`preview_plugin_setup` and `apply_plugin_setup` read the document from
the installed package), so a plugin's record types, templates and workflows are
reviewed with the same preview and upgraded with the same rules. See the
[plugin setup API](plugin-setup-api.md).

## Not in the file

Lab data, people, groups and roles, secrets, connection addresses, signatures,
audit history, settings, plugins and everything a pipeline run made. Anything in
a configuration that names a person or a subscription of this lab is removed on
export.

## Drafts, approval and pipelines

- **One import is enough.** A record type arrives as a draft version, because
  publishing one always needs approval. Its registry settings and rules are
  held with the draft and apply the moment the version is published.
- **Send all drafts for approval at once** with `submit_lab_setup_drafts`
  (`schema:write`; assistant card `sheetbase.setup.submit`; the import result
  in Settings has a "Send for approval" button). It asks owners and reviewers,
  both of whom must approve, and the person asking cannot approve. It returns
  `{ submitted, items }` with each record type's `status` (`submitted`,
  `already waiting` or `failed`). Deciding and publishing stay in the app.
- **Pipelines** arrive as drafts. The preview says what the lab must supply:
  an ask step asks the person importing until the lab chooses who to ask, and a
  webhook step is left out (destinations belong to a lab) so it can be added
  again. A pipeline with a Python step carries its code in the file. The
  preview says it contains Python and each plan item has a `code` list
  (`step`, `language`, `source`) so the admin can read it first. The file's
  `pythonRuntime` is ignored: the draft is saved with a placeholder runner pin.
  Nothing from the file runs: the placeholder cannot be sent for approval,
  published or executed. An admin opens the pipeline, saves it in the editor
  (which pins this install's Python runner) and then publishes it as usual.
