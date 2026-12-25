# Build a plugin

A plugin adds work to Sheetbase in Python, or in any language at an address you run (see [A plugin in any language](plugins-any-language.md)). This page takes one from nothing to
installed, once from the author's side and once from the scientist's. The
reference is [the plugins API page](../api/plugins-api.md); the runnable example
is `sdks/plugin-python/examples/cell-count`.

## What you can add

Twenty-nine places in the app take a plugin: the ones below, and the screens
listed after the table. Each is declared in `plugin.json` under `provides`, and
has its own switch in **Settings → Workspace → Plugins**. Every key of every
point, and which permission each app tool needs, is in
[the plugin reference](../api/plugin-reference.md), written from the code.

| Point                 | Declare it as           | Your function                                               | Where people meet it                                    |
| --------------------- | ----------------------- | ----------------------------------------------------------- | ------------------------------------------------------- |
| Operations            | `operations`            | `fn(input) -> dict`                                         | Assistant, MCP, pipelines, API                          |
| Calculators           | `calculators`           | `fn(input) -> dict`                                         | Bench calculator, "More" tab; also assistant, MCP, API  |
| Pipeline steps        | `pipeline-steps`        | `fn(tables, settings) -> DataFrame`                         | Pipelines: combine or reshape tables                    |
| Analysis kinds        | `analysis-kinds`        | `fn(rows) -> rows or DataFrame`                             | Analysis studio                                         |
| Checks                | `checks`                | `fn(df) -> {status, message}`                               | "A plugin check passes" gate condition                  |
| Search                | `search-providers`      | `fn({query, documents}) -> {hits}`                          | Search page, assistant, MCP                             |
| Connectors            | `connectors`            | `run(input)` and `parse({responses, parameters})`           | Import: "Pull data in from another tool"                |
| Publishers            | `publishers`            | `run(input)` and `parse({responses, parameters})`           | Dataset menu "Send to…", pipelines, assistant, MCP, API |
| Notification channels | `notification-channels` | `run(input)` and optional `parse({responses, destination})` | Settings → Notifications                                |
| Importers             | `importers`             | `fn(content, filename) -> rows`                             | Import, for file types Sheetbase does not read          |
| Exporters             | `exporters`             | `fn(rows, options) -> str or bytes`                         | Dataset menu: "Download as …"                           |
| File previews         | `previews`              | `fn(content, filename) -> {kind, …}`                        | Notebook file blocks: "Show as …"                       |
| Same-thing rules      | `sameness-keys`         | `fn(values) -> {key}`                                       | Registry: warning before a repeat is added              |
| Event reactions       | `event-hooks`           | `fn({event, record}) -> after answer`                       | Inbox, record panel, record fields                      |
| Save hooks            | `record-hooks`          | `fn({record, …}) -> before or after answer`                 | Saves and uploads, record panel, sign-offs, gates       |
| Instrument files      | `instrument-parsers`    | `fn(content, filename) -> rows`                             | Import, for an instrument's own files                   |
| Label layouts         | `label-formats`         | `fn({record, kinds}) -> {lines}`                            | Label templates, sample labels, printing                |
| Barcode formats       | `barcode-formats`       | `fn({value}) -> {modules}` or `{grid}`; optional `parse`    | Label templates, Scan, stocktake                        |
| Storage rules         | `storage-rules`         | `fn({sample, to, from}) -> {status, message}`               | Every move of a sample into a place                     |

The examples under `sdks/plugin-python/examples` (`lab-rules` shows save hooks) between them use every
point except operations and analyses (see `cell-count` for those):

- `bench-extras`: a master mix calculator, a values check, a blank-subtracting
  step and a reminder when a sample is released.
- `sequence-files`: FASTA import, export and preview, and a rule that two
  strands of one sequence are the same thing.
- `lab-rules`: save hooks: a check and fill before a save, a summary and search
  entry after one, a sign-off when an experiment goes to review, and a check on
  uploads.
- `lab-inventory`: an instrument reader that skips a preamble, a compact cryo
  label, a Code 39 barcode (drawn and read back) and a cold-chain storage rule
  that refuses a -80 °C sample in a warmer freezer.
- `outbound-tools`: a publisher that sends a dataset to a lab information
  system and a notification channel that delivers notifications as Slack
  messages (see "Sending data out" below).
- `lookup-tools`: a search that ignores dashes and leading zeros in
  identifiers, and a PubChem connector.

- **Blocks and panels**: a notebook block, or a tab on record pages. Either
  describe the screen in Python with `sheetbase_plugin.ui` (Sheetbase draws it,
  so it looks like the rest of the app), or bring a page of your own under `ui/`
  that runs in a sandboxed frame.
- **Table cells**: say how a value looks (a pill for pass/fail, a bar out of 100,
  a sparkline) with `display`, or draw it yourself with `render`: a page in
  `ui/` that is handed the values on screen and answers with an SVG, a picture
  or text for each. What reaches the table is data, so large tables stay quick
  and no plugin code runs inside a cell.
- **Your own screens, in TypeScript or JavaScript**: `pages` (a page under
  "Plugins" in the sidebar), `settings-pages` (a page in Settings, for admins),
  `dashboard-widgets` (a card on Home), `report-sections` (a section a person
  adds to a report; what you hand back is frozen into the report as text) and
  `blocks`/`panels` with `ui`. Each is an entry file in `ui/` that runs in the
  sandboxed frame. Use any npm library: you bundle it into `ui/` yourself
  (see "Screens in TypeScript" below).
- **Computed columns and column actions**: a column worked out from each row's
  fields, with entries in its header menu.
- **Row actions**: something to do with the chosen rows, such as an export.
- **Field types**: a type for a model field, such as a batch code with a pattern
  and a display. Its lengths, pattern and range are enforced by the database on
  every write (forms, API, import, assistant, pipelines) while the plugin is on
  and its field types point is switched on; the plugin's code is not run. Add
  `input: "ui/input.html"` to replace the text box with your own control, such
  as a structure drawer or a sequence editor.

Logic is Python; screens are JavaScript or TypeScript. Plugins cannot read your
data unless a call hands it to them: the Python runs in an isolated sandbox with
no database and no files but its own. It can use any Python package you declare,
and it can reach only the hosts the administrator approved. A plugin screen runs
in a sandboxed frame with no cookies and no view of the rest of the app; its only
way out is `fetch` to the plugin's own operations.

Each hook has a small runnable example in `sdks/plugin-python/examples`:
`dilution-block` (a block and a panel from Python screens), `ui-counter` (a block
with its own page), `cell-looks` (table cell displays and a field type) and
`plate-tools` (a computed column, a column action and two row actions) and
`sequence-tools` (every kind of screen above, written in TypeScript with d3
bundled in: a block, a field input, a cell renderer, a page, a settings page, a
Home card and a report section).

## As the author

Install the helper and make a folder to start from:

```sh
# Settings → Workspace → Plugins → Developer kit downloads a zip with the helper,
# the screen build tool and the docs. Unzip it and run ./sheetbase-plugin there
# (python3 -m sheetbase_plugin on Windows). No install, nothing is published.
sheetbase-plugin init --list              # every kind of plugin you can start from
sheetbase-plugin init cell-count          # an operation; add --kind block, parser, hook, page...
cd cell-count
```

You get a manifest and one function. `--kind` starts from any of the 33
points with a small plugin that does one real thing and validates as it is;
screen kinds also get `ui-src/` (TypeScript) and the files it builds into
`ui/`. Editors check `plugin.json` against `plugin.schema.json` (the manifest
names it in `$schema`).

`plugin.json` says what the plugin adds:

```json
{
  "id": "acme.cell-count",
  "name": "Cell count",
  "version": "1.0.0",
  "description": "Viability and seeding volume from a cell count.",
  "provides": {
    "operations": [
      {
        "id": "viability",
        "title": "Cell viability",
        "description": "Gives the percentage of live cells from a live and a dead count.",
        "access": "read",
        "inputs": [
          { "name": "live", "type": "integer", "required": true },
          { "name": "dead", "type": "integer", "required": true }
        ],
        "outputs": [
          { "name": "viability", "type": "number", "required": true },
          { "name": "total", "type": "integer", "required": true }
        ],
        "run": "counting:viability"
      }
    ]
  },
  "examples": [
    {
      "operation": "viability",
      "input": { "live": 92, "dead": 8 },
      "output": { "viability": 92.0, "total": 100 }
    }
  ]
}
```

`python/counting.py` is plain Python:

```python
from sheetbase_plugin import PluginError

def viability(input):
    live, dead = input["live"], input["dead"]
    if live + dead == 0:
        raise PluginError("Count at least one cell.")
    return {"viability": round(100 * live / (live + dead), 1), "total": live + dead}
```

The `description` matters: the assistant reads it to decide when to use the
operation. `PluginError` is for expected problems; the message is shown to the
person as written.

Try it as you write:

```sh
sheetbase-plugin dev .     # checks the files and runs the examples on every save
sheetbase-plugin run viability --input '{"live": 0, "dead": 0}'
sheetbase-plugin pack .    # acme.cell-count-1.0.0.sbplugin
```

`run` and `dev` use the same loader the app uses, so what passes here runs there,
but on your machine there is no sandbox, and the packages are whatever is installed
in your own Python: `pip install` what you declare (below) before you try it.

### Settings an administrator sets

An operation that needs an address or a token declares `settings` beside its
inputs. An administrator sets them once under **Settings → Workspace → Plugins →
Connections**; a secret is sealed and never shown again. Settings are shared by
name across the plugin's operations: declare `token` on each operation that needs
it, identically (same label, secret and required), and the administrator enters it
once. The function receives
them as `input["_settings"]`:

```json
"settings": [{ "name": "token", "label": "protocols.io token", "secret": true, "required": true }]
```

```python
def search(input):
    token = input["_settings"]["token"]
```

If a required setting is missing the call stops with a sentence that tells an
administrator where to set it. Try it locally with
`sheetbase-plugin run search --input '{…}' --settings '{"token": "x"}'`.

### Packages and hosts

Declare the Python packages your code needs, and any hosts it calls, in
`plugin.json`:

```json
"python": {
  "requirements": ["rdkit>=2024.3", "biopython==1.84"],
  "network": ["eutils.ncbi.nlm.nih.gov", "*.ebi.ac.uk"]
}
```

`requirements` are pip requirement lines: any package pip can install, with or
without versions, extras (`pandas[performance]`) or an environment marker. There is
no list of allowed packages and no cap on how many. Pin versions you depend on:
the install is done once when the plugin is added and reused, so a pinned list is a
reproducible one. pandas and NumPy are always there (the analysis functions are
given a DataFrame).

`network` are host names, exact or `*.example.org` for sub-domains, on any port.
The administrator sees both lists before adding the plugin and approves them by
adding it. The runner puts the proxy settings (`HTTPS_PROXY` and friends) in the
environment, so `requests`, `urllib`, `httpx` and Biopython's Entrez all work with
no code of yours; a socket opened by hand has no route. Anything not listed is
refused, so list every host you call, including the ones a library redirects to.

## As the scientist

An owner or administrator opens **Settings → Workspace → Plugins**, chooses **Add a plugin**
and picks the file. Sheetbase reads it and shows, before anything is added:

- what it is and who made it;
- what it asks for, in plain words (it runs its own Python in a sandbox; the
  packages it installs; the hosts it reaches; any access it declares);
- what it adds: "Cell viability · reads", "Seeding volume · reads";
- for an update, what is new and what was dropped.

They tick that they have read it and trust it, and add it. That also approves the
packages and hosts it showed. Sheetbase installs the packages in the background
(Settings → Workspace → Plugins shows "Packages: installing…", then "installed", or the
installer's own message if a package could not be installed, with **Install
again**). The plugin stays off until they switch it on, and each part
(operations, analyses) has its own switch.

**Python settings** on a plugin's row show what it installed and the hosts it may
reach, and let the administrator change how much one call may use. The defaults are
generous on purpose, and nothing caps what can be given:

| Setting                     | Default     |
| --------------------------- | ----------- |
| Time                        | 600 seconds |
| Memory                      | 4096 MB     |
| Processor cores             | 2           |
| Processes and threads       | 512         |
| Scratch disk                | 2048 MB     |
| Data in a call (each way)   | 256 MB      |
| Rows in a call              | 5,000,000   |
| Calls per person per minute | no limit    |

A call that hits one stops with a message that names the setting. Settings are
kept when the plugin is updated.

From then on, with no further work from the author:

- the assistant answers "what's the viability if I counted 92 live and 8 dead?"
  by calling the operation, and shows a confirm card for anything that writes;
- an agent over MCP sees the same tool, and a write waits in the Inbox under the
  workspace's agent policy;
- a pipeline step can use "Cell viability" like any built-in action;
- a script can call it:

```sh
curl -X POST https://your-sheetbase/api/plugins/cell-count/viability \
  -H "Authorization: Bearer $SHEETBASE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"input": {"live": 92, "dead": 8}}'
```

```python
from sheetbase import SheetbaseClient
SheetbaseClient(...).plugins.call("cell-count", "viability", {"live": 92, "dead": 8})
```

Every call is audited with the plugin and the SHA-256 of the code that ran,
except a search, which only the plugin's log keeps.

## Screens

```python
from sheetbase_plugin import ui

def screen(payload):
    # payload: {"context": {...}, "state": ..., "event": None or {"action", "values"}}
    return ui.screen(
        ui.stack(
            ui.heading("Colonies"),
            ui.form(ui.number_input("count", "Count", required=True),
                    submit=ui.submit("Save", "save")),
        ),
        state={"saved": True},
    )
```

Declare it as `"screen": "module:function"` on a block or panel. A computed
column function takes the rows (a list of dictionaries) and returns one value per
row; an action takes `{"rows": [...]}` and returns a dictionary with any of
`notice`, `view` and `download`.

Try them before you pack. `sheetbase-plugin try block dilution --payload '{...}'`
(or `panel`, `column`, `column-action`, `row-action`) runs one hook on a payload and
checks the answer with the same rules Sheetbase uses. `sheetbase-plugin preview`
serves a page on your own machine: a plugin page runs in the same sandboxed frame
with the same `sheetbase-ui.js`, `sheetbase.call` runs your operations locally, and
every Python screen, column and action has a box to run it and see whether
Sheetbase would accept the answer. Nothing leaves your machine.

## Screens in TypeScript

Write each screen as a small HTML file in `ui-src/` that points at a module,
and import whatever npm libraries you like:

```html
<!-- ui-src/map.html -->
<div id="app"></div>
<script type="module" src="./map.ts"></script>
```

```ts
// ui-src/map.ts
import { arc } from 'd3-shape'
sheetbase.onContext(async (context) => {
  const response = await fetch('/operations/analyse', {
    method: 'POST',
    body: JSON.stringify({ sequence: context.state?.sequence }),
  })
  // draw with plain DOM, or any library you bundled
})
```

Then run `node sdks/plugin-ui/bin/sheetbase-plugin-ui.mjs build <plugin folder>`
(a starter's `ui-src/` has this as `npm install && npm run build`).
It type checks the sources first (when `ui-src/` has a `tsconfig.json` and TypeScript
is installed there, as the starters arrange) and stops on an error;
`--no-typecheck` skips that. A call a screen makes that is refused, such as a
missing permission, rejects its promise with the reason; a screen that does not
catch it shows the reason in a banner instead of staying on "Loading…".
It bundles each module (and everything it imports, including CSS, images, fonts
and WebAssembly) into one script and writes `ui/map.html`, `ui/map.js` and
`ui/map.css`, which are what you declare in `plugin.json` (`"ui": "ui/map.html"`)
and pack. The output is the same on every run, so commit it. Sheetbase never
bundles or runs a build for you: the package is exactly what you wrote.

What a screen can use, besides the browser itself, is the global `sheetbase`:

- `onContext(fn)` and `onRender(fn)`: what the screen is handed. A cell renderer
  gets `[{ key, value }]` and returns `[{ key, svg?, text?, tone? }]`.
- `fetch('/operations/<id>', { method: 'POST', body })`: a proxied `fetch` to
  this plugin's own operations, run as the person (and asking them first when
  one writes). Any other address answers 404; nothing else leaves the frame.
- `call(operation, input)`, `setState(state)`, `notify(text)`, `resize()`.
- `setValue(text)` (a field input), `setSection({ title, text })` (a report
  section) and `navigate(path)` (to a page inside Sheetbase).
  A screen that has a table to show calls `table({ columns, rows, sort })` and
  Sheetbase draws it below the screen with the app's own table, so it looks and
  sorts like every other table. Each cell is `{ text, svg, image, href, shade, sort }`:
  `href` makes it a link inside Sheetbase, `shade` (0 to 1) tints it for a trend
  down a column, and `sort` is what the column sorts by when that is not the text.
  A cell can also be `status: { label, tone }` (the app's status dot; tone is
  `draft` (not started), `progress` (active), `review` (waiting), `warn`
  (needs attention), `ok` (done), `bad` (problem), `stored` (ended), `none`,
  `analysis` or `lab`; the old `unplaced` still draws, as `warn`) or `link: { kind, id }` (the app's record
  link, with its peek). Do not draw your own grid in a screen.

The rest of a screen uses the kit, `sheetbase.ui`, so it looks like the app in
light and dark: `select({ options, value, label, onChange })`,
`field(label, control)`, `button(label, { primary, onClick })`,
`status(label, tone)` and `link(label, path)`. A screen that writes its markup
as one template string leaves `<span data-sb-button="Label"></span>` where a
button goes and calls `sheetbase.ui.buttons(root)`. Native `<select>`,
`<button>`, `<table>` and `<a href>` in a screen's source fail the repository's
UI check (`node scripts/check-ui.mjs`).

State saved with `setState` for pages, settings pages and widgets is kept in
that browser, for that person. A notebook block keeps its state with the block.

## Calling into Sheetbase

A plugin gets the same capabilities as the assistant and the API: every tool the
MCP server has is open to it under its MCP name (`sheetbase.lab.act`,
`sheetbase.canonical.read`, `sheetbase.search` and the rest). A tool added for
agents is there for plugins the moment it exists; there is no separate list.

- A call without the scope is refused with a sentence that names it ("This plugin did
  not ask for projects:read, which sheetbase.search needs. Add it to "permissions"
  in plugin.json."). The plugin reference in the developer kit
  (Settings > Workspace > Plugins) lists the scope for every tool and lab action,
  written from your Sheetbase's own tools.
- A tool answers with its JSON. A tool that lists things answers `{"result": [...]}`:
  `sheetbase.search` gives one row per match, with `record_id`, `kind`, `identifier`,
  `title`, `status`, `project_id`, `rank` and `deep_link`. It takes `query` and an
  optional `limit` and has no filter for the kind, so keep the rows you want yourself
  (`row.kind == "experiment"`). In Python, `host_call("sheetbase.search", {"query": "…"})`
  returns the same object.
- The manifest's `permissions` must include the scope the tool needs (for lab
  actions, `lab:read` or `lab:write`). The administrator sees them when the
  plugin is added.
- Everything runs as the person using the plugin, so row-level security and the
  action's own role checks decide what is possible, and every call is written to
  the audit trail under the plugin.
- A call that changes something (a `lab:write` action) asks the person first.
- **From a screen**: `sheetbase.host('sheetbase.lab.act', { action: 'add_compound_lot', arguments: { p_compound_id } })`.
- **From Python**: `from sheetbase_plugin import host_call, host_calls`, then
  `lots = host_call("sheetbase.lab.act", {"action": "list_compound_lots", "arguments": {"p_compound_id": id}})`.
  The operation stops at a call it has no answer for, Sheetbase makes the call,
  and the operation runs again from the top with the answers so far, so each
  call is made once. Keep what happens before a call dependent only on the input
  and earlier answers (no clock, no random numbers) and do not catch
  `BaseException`. A refused or failed call raises `HostError` (with `.code`).
  This works wherever the operation runs: an app screen, the token route, MCP,
  the assistant, or a pipeline step.
  A change made this way is saved as soon as it is made. It is not rolled back if
  your operation fails afterwards, so make changes last, or make them safe to
  repeat.

## The other points

Each one is a short declaration and one function. The examples show them in full;
this is what to expect.

**Calculators and pipeline steps** are called like operations. A calculator's
`inputs` and `outputs` become a form on the calculator's "More" tab (and an
assistant tool, an MCP tool and an API route). A step receives each input table
as a pandas DataFrame and returns one:

```python
def subtract_blank(tables, settings):
    df = tables["readings"].copy()
    df["value"] = df["value"] - float(settings.get("blank", 0))
    return df
```

![A plugin calculator on the bench calculator's More tab](screenshots/plugins/calculator.png)

**Checks and gates.** A check reads a table and says `pass`, `warn` or `fail`
with a message. On an experiment, a gate can require "A plugin check passes" for
a table block; **Run check** reads the table, runs the plugin and stores the
answer with a fingerprint of the table, so a gate that was met stops being met
when the table changes. `warn` counts as met.

```python
def readings_present(df):
    missing = int(df["value"].isna().sum())
    return {"status": "fail" if missing else "pass", "message": f"{missing} missing"}
```

![A gate that needs a plugin check, after Run check](screenshots/plugins/gate-check.png)

**Search.** The provider gets the search words and the records the person may
see, and answers with hits. Results appear in their own "Found by plugins"
table, never mixed into the built-in ranking, and the assistant and MCP search
tools return them too.

```python
def search(input):
    return {"hits": [{"id": d["id"], "score": 1.0, "snippet": "Matches the number"}
                     for d in input["documents"] if input["query"] in d["title"]]}
```

![Plugin results on the search page](screenshots/plugins/search-plugin.png)

**Importers and connectors** produce rows, which go through the same column
mapping and checks as a file. Sheetbase keeps the converted table, not the
original file. A connector never touches the network itself: `run` says which
URLs it needs (only the hosts it declared), Sheetbase fetches them, and `parse`
turns the answers into rows. What a person types for a connector's settings is
used for that pull only and is not stored.

**Instrument parsers** (and importers) answer a list of rows: each row is an
object whose keys are the column names. Values can be text, numbers, `true`/`false`
or `null`, as JSON; return numbers as numbers (`{"well": "A1", "value": 0.512}`)
and let the column mapping and checks do the rest. The function gets the file's
text and its name, and raises `PluginError("…")` to refuse a file with words the
person will read. An example for a parser or importer gives the file inline
(`"input": {"filename": "run.csv", "content": "well,value\nA1,0.5"}`) or from your
folder (`"input": {"file": "tests/run.csv"}`; `tests/` is never packed);
`plugin-dev-loop.md` in the kit lists the input of every kind.

**Exporters** appear in a dataset's menu as "Download as FASTA (.fasta)" and are
also available at `GET /api/export/dataset/{id}?format=plugin.<key>.<id>`.
Every download is recorded like a built-in export.

![A plugin format in the dataset menu](screenshots/plugins/dataset-export.png)

**File previews** show a file's contents on the page: return
`{"kind": "table", "columns": [...], "rows": [...]}` or `{"kind": "text", "text": "..."}`.

**Same-thing rules.** The rule gets the entry's fields (the ones it names, taken
from the model's fields of the same name) and returns a key. Entries with the
same key are flagged as repeats when someone adds one in the registry. An
administrator picks the rule in the model's registry settings. From then on
every way of adding an entry carries the key: the add-entry screen, an import and
the assistant work it out for you, and an API caller passes it as
`p_sameness_value` to `create_registry_entry`. An entry added without it, or with
a key that is already registered, is refused. Editing an entry drops its key, so
a repeat made by editing is not caught.

![A repeat caught by a plugin rule](screenshots/plugins/same-thing-warning.png)

**Event reactions** run when something happens (see the event catalogue for
names). They answer the same way a hook that runs after a save does (see below):
notes go to the Inbox of the person whose change set them off and stay until they deal with them, and they can also write a summary, add search entries, raise flags, ask for
sign-offs and change fields on records. A plugin's own changes never set
reactions or hooks off again.

```python
def remind_on_release(input):
    return {"notes": [{"title": "A sample was released",
                       "body": "Add it to the freezer log if it left cold storage."}]}
```

![A plugin note in the Inbox](screenshots/plugins/inbox-note.png)

Everything above is listed per plugin, with a switch for each part:

![Settings, Plugins](screenshots/plugins/plugins.png)

## Sending data out

Publishers and notification channels send things to other systems. Plugin
Python never reaches the network. Instead it works in steps: your function
returns the requests to make, Sheetbase makes them (only to hosts you declared,
only over HTTPS, never following a redirect), and your `parse` function reads
the answers.

- A **publisher** takes a table (`rows`), an optional `name` and the
  parameters you declare, and returns `{ "requests": [...] }`. Its `parse`
  function receives `{ responses, parameters }` and returns
  `{ "message": "...", "link": "..." }`. It appears as "Send to ..." on a
  dataset, and as an assistant action, MCP tool, API call and pipeline step.
- A **notification channel** takes `{ notification, destination, settings }`
  and returns requests. Each person adds a destination (a Slack member ID, say)
  in Settings > Notifications. An optional `parse` function can turn a
  refusal the service reports with a 200 into an error; without one, any
  non-2xx answer is a failure.
- Both can declare `settings` (an API address, a token). An administrator sets
  them under Settings > Workspace > Plugins > Connections. Secrets are stored sealed and
  are never shown again. The plugin receives them only for the call that
  needs them.

See `sdks/plugin-python/examples/outbound-tools` for a publisher and a Slack
channel in full.

## Save and upload hooks

`record-hooks` run when a record or a file is created, edited, uploaded or
changes status. Each declares `when` (any of `created`, `edited`, `status-changed`,
`uploaded`), `timing` (`before` or `after`), and optionally `kinds` (record
kinds, such as `experiment`), `statuses` (only with `status-changed`) and
`file` (`text` or `base64`, only with `uploaded`, to be handed the file's
content). The sample `lab-rules` uses all of it.

A function is handed `{when, timing, record, previous, changed, changes, file}`:
the record as it will be (before) or is (after), the record as it was, the names
of the fields that changed and, for an upload, the file's name, type, size and
(if asked for) content.

`record` is `{id, identifier, kind, title, status, tags, properties, custom_fields,
project_id}`. `kind` is the key of the record type (such as `experiment`; `kinds`
filters on it), `identifier` is its ID as people see it, `properties` holds the
built-in fields and `custom_fields` the fields a lab added to that type, each under
its own key. A field's key is its label in lower case with every run of other
characters turned into `_` ("Protocol note" is `protocol_note`; a second field
with the same label gets `_2`), so a hook reads it as
`record["custom_fields"].get("protocol_note")`. `id` is `null` on a first save. Only things stored as records run these
hooks: a physical sample or a storage place is not one. To check where a sample goes,
use a `storage-rules` item; to react to a release, an `event-hooks` item for
`sample.released`.

**Before a save**, a hook answers with any of:

- `refuse`: stop the save. The words are shown to the person who tried to save
  (the data API answers `422` with the plugin's name and the words).
- `warn`: let the save through and show the words.
- `set`: fill in `custom_fields`, `properties` or `tags` on what is being saved.

Nothing else is accepted. A hook before a save cannot reach another record or
table.

**After a save**, a hook answers with any of:

- `notes`: up to 5 notes for the Inbox.
- `summary`: one line shown on the record's panel, replacing the last one; an
  empty string removes it.
- `index`: entries (`index`, optional `entry`, `text` and/or `vector`) for the
  plugin's own search indexes. A search provider can answer
  `{"hits": [], "nearest": {"index": "summaries", "text": "…", "vector": [...]}}`
  to have the app rank an index by words, by a vector (any width; entries of
  another width are skipped) or both, for the person searching.
  For a lot of records, mark the provider `"indexed": true` and answer
  `"nearest": {"index": "…", "text": "…", "verify": true, "limit": 5000}` when
  the input has `"stage": "plan"` (it comes with no documents). The app asks the
  database for the records closest in that index, hands only those to the
  provider again with `"stage": "rank"`, and the provider checks and scores them
  as usual. `limit` is the plugin's choice. The chemistry plugin does this: its
  hook puts each compound's pattern fingerprint (as words, so a substructure
  search is an indexed all-words match) and a short fingerprint vector in an
  index, and its search then checks only the compounds the index found.
  `POST /api/plugins/reindex {"extensionKey": "…"}` (owners and administrators)
  runs the plugin's `after` hooks over records saved before it was added and
  keeps only their `index` entries.
- `flags` and `clear`: raise or clear a hold on the record by key. A gate
  condition "plugin_flag" (extension key, optional flag key) is met while the
  plugin has nothing open on the record.
- `sign_off`: ask for a step pressed by a person with one of the listed `roles`
  (`approvals` needed, `independent` keeps the person whose change asked for it
  from pressing it). A plugin never signs, approves or attests. Asking again
  after it was cleared opens it afresh.
- `changes`: set `custom_fields`, `properties` or `tags` on the record or, with
  `record`, another record. Never status, title, owner, links, signatures or
  anything locked. Changes are made as the person whose change set the plugin
  off, so their access applies, and each is audited.

What to expect:

- A hook that breaks or is too slow never stops a save; the person is told it
  did not run, and the failure is in the audit trail.
- Before-save hooks see saves made through the data API, the app and the
  server's own data client: writes to records and the calls that create a
  record, edit its custom fields or change its status. Anything else that
  changes a record (a database job, a call that edits several things) reaches
  the hooks that run after a save.
- Binary file content is only handed over when the hook asks for `base64`.
- A sign-off from a plugin is an approval step, not a password signature.

## Bring your own setup

A plugin can also set up the lab around it: record types with their fields and
rules, shared term lists, sheet layouts, record workflows, notebook templates and
pipelines. Put them in `setup.json` beside `plugin.json`, in the format Settings,
Setup file exports (see the [setup file format](../api/setup-file-api.md)), and
give every item a stable `key`.

Adding the plugin shows the administrator what the setup would add or change in
their lab before anything happens, then lets them choose per item. New items are
created; items that differ from the lab's own are left alone unless they take
yours. Nothing is deleted, record types that need approval arrive as drafts, and
removing the plugin later leaves what it added. When you ship a new version, the
administrator sees what changed against their lab. The details are in the
[plugin setup API](../api/plugin-setup-api.md).

## Signed plugins

A plugin can carry a signature, so an administrator sees who made it and that
no file changed since. Unsigned plugins work as always and are marked "Not
signed" in the install review. A lab's own plugin needs no signature.

- `node scripts/plugin-signing.mjs keygen <name>` makes a key pair. An
  administrator trusts the public half in Settings → Plugins → Signers (name and
  the 44-character key), which is recorded in the audit trail; removing it marks
  the plugins it signed as signed by a key no longer trusted and leaves them on.
  Keys can also ship with the install in `plugins/trusted-keys.json` or the
  `SHEETBASE_PLUGIN_TRUSTED_KEYS` setting (the same JSON). The private key (`<name>.private.pem`) stays
  outside the repository.
- `node scripts/plugin-signing.mjs sign <folder> <private.pem>` writes
  `<folder>/plugin.sig`. Sign last: any later change to any file, or a file
  added or removed, makes the install refuse the plugin.
- At install, a signature from a trusted key shows "Signed by <name>". A key
  the install doesn't trust, a signature that doesn't match its key, and files
  that changed after signing are each refused with a plain message.

Ed25519 over a SHA-256 of every file except `plugin.sig`.

## The catalogue

Settings → Plugins → Add plugin also lists the plugins the install can add: the
ones that come with Sheetbase and the examples in the repository. Each shows
what it adds, how much access it asks for and who signed it, and opens the same
review as an uploaded file before anything is installed. The list is read from
the install's own folders (`plugins/` and `sdks/plugin-python/examples/`,
overridable with `SHEETBASE_PLUGINS_DIR` and `SHEETBASE_PLUGIN_EXAMPLES_DIR`);
nothing is fetched from outside.

## Updating

Pack a new version (change `version`) and add it the same way. Sheetbase
recognises the plugin id, shows what changed, replaces the code and switches the
plugin off until an administrator has looked at it again.

## Limits

None that are yours to plan around. A package is checked for size only so a
malformed zip can't exhaust the server (by default 2,000 files, 16 MiB each, 64 MiB in all, 32
MiB zipped; an administrator changes or removes each with `SHEETBASE_PLUGIN_MAX_FILES`, `_MAX_FILE_MB`, `_MAX_TOTAL_MB` and `_MAX_ARCHIVE_MB`, where `0` means no bound), and declarations are bounded far above what a real plugin has (1,000
per point, 500 fields each). How much one call may use is the administrator's
setting per plugin (see above), not a limit of the platform. What a deployment
has to provide for packages and hosts is in
[Python pipelines](../operations/pipeline-python.md).
