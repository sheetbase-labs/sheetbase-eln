# Data check API

The data check looks at a lab's record fields and dataset columns and lists what
could be set up better: a unit written only in a number field's name
(`IC50 (nM)`), a field that never says what it means, a text field named
after a record type (`Sample`) that could be a link, and a species, tissue, cell
type, cell line, strain or organism field that could use a shared list. Each finding has a one-step fix. A fix only fills
in what is empty, records what it changed, and can be undone. A finding someone
dismisses stays dismissed until it is restored.

| What              | MCP and assistant              | Python SDK                             | Needs          |
| ----------------- | ------------------------------ | -------------------------------------- | -------------- |
| Read the report   | `sheetbase.data_check.report`  | `client.rpc.data_check_report()`       | `lab:read`     |
| Fix one finding   | `sheetbase.data_check.fix`     | `client.rpc.apply_data_check_fix(...)` | `schema:write` |
| Undo a fix        | `sheetbase.data_check.undo`    | `client.rpc.undo_data_check_fix(...)`  | `schema:write` |
| Dismiss a finding | `sheetbase.data_check.dismiss` | `client.rpc.dismiss_data_check(...)`   | `schema:write` |
| Show it again     | `sheetbase.data_check.restore` | `client.rpc.restore_data_check(...)`   | `schema:write` |

In the assistant, a read is an answer and each write is a confirm card that shows
what will change.

The actions behind them are `data_check_report`, `apply_data_check_fix`,
`undo_data_check_fix`, `dismiss_data_check` and `restore_data_check`, also on
`POST /api/db/rpc/<action>`.

A link fix (`text_should_link`) adds a link field beside the text one, to the
record type in its name; the text and its values stay. Undoing it takes the new
field out of a draft, or retires it, so nothing entered is lost.

A shared-list fix (`share_choices`) makes a field use a shared term list. A field
that already has choices gets a list made from them and starts to use it, and every
choice stays. A text field keeps its text: a new choice field using the list comes
beside it, the list holds the values already typed, and on a built-in kind the
matching choice is filled in. Undoing it takes the new field out (or retires it),
clears only the choices the fix filled in, or points the field back at its own
choices. The list stays in the lab's term lists. Findings carry `field_type`.

## Where a fix lands

A built-in kind (a sample, a material) changes at once. A dataset schema, and a
record type the lab made, keep its fields in versions, and publishing a version is a review step, so
a fix on one goes into a draft version only (`model_version` on the fix, and
`draft_version` on the finding while it waits). Publish the draft from the record
type's page. The check never publishes.

## Events

`data_check.fixed`, `data_check.fix_undone`, `data_check.dismissed` and
`data_check.restored` go to webhooks, pipelines and the change feed. See the
[event reference](event-reference.md).

## Tables

`data_check_fixes` (what each fix changed, before and after) and
`data_check_dismissals` are readable on the table API.
