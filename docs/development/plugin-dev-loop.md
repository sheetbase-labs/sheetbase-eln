# Try a plugin on your machine, then live

Every kind of plugin can be tried on your own machine from example inputs, with
no Sheetbase running. When it works there, a live link installs it into a test
Sheetbase on every save and prints what the plugin does there. This page is the
whole loop. [Build a plugin](build-a-plugin.md) says what each kind is for;
[the plugins API page](../api/plugins-api.md) is the reference.

## 1. Examples: what Sheetbase would send

An example in `plugin.json` names a point, the item's `id` and the `input`
Sheetbase would give it. Optional parts: `expect` (what the answer must contain),
`host` (fake answers to `host_call`), `responses` (what a web service would
answer a connector, publisher or channel) and `expectProblems: true` (a negative
example that passes when Sheetbase would refuse it).

```json
{
  "point": "checks",
  "id": "readings-present",
  "input": { "rows": [{ "reading": 1.0 }, { "reading": null }] },
  "expect": { "status": "fail" }
}
```

The older `{ "operation": "...", "input": {...}, "output": {...} }` still works.

| Point                                                             | `input`                                                                                            |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `operations`, `calculators`                                       | the declared inputs                                                                                |
| `analysis-kinds`                                                  | `{ "rows": [...] }`                                                                                |
| `pipeline-steps`                                                  | `{ "tables": { "<table>": rows }, "parameters": {...} }`                                           |
| `checks`                                                          | `{ "rows": [...] }`, keyed by the check's input names                                              |
| `blocks`, `panels`                                                | `{ "context": {}, "state": {}, "event": {...} }`                                                   |
| `columns`                                                         | `{ "rows": [...] }`, or `{ "action": "<id>", "rows": [...] }` for one of its actions               |
| `row-actions`                                                     | `{ "rows": [...] }`                                                                                |
| `record-actions`, `block-actions`, `slash-commands`               | `{ "record": {...} }`, plus `"block"` or `"query"`; `try` uses a sample record                     |
| `assistant-knowledge`                                             | nothing to run; `test` checks the note and prints it as the assistant sees it                      |
| `search-providers`                                                | `{ "query": "...", "documents": [{ "id", "type", "title", "text" }], "stage"? }`                   |
| `connectors`                                                      | `{ "parameters": {...}, "settings": {...} }` and `responses`                                       |
| `publishers`                                                      | `{ "rows": [...], "name", "parameters": {...}, "settings": {...} }` and `responses`                |
| `notification-channels`                                           | `{ "notification": { event, title, body, link, at }, "destination", "settings" }` and `responses`  |
| `importers`, `instrument-parsers`, `previews`                     | `{ "file": "tests/run.csv" }` (read from your folder, never packed) or `{ "filename", "content" }` |
| `exporters`                                                       | `{ "rows": [...], "parameters": {...} }`                                                           |
| `sameness-keys`                                                   | `{ "values": {...} }`                                                                              |
| `event-hooks`                                                     | `{ "event": { name, entityType, entityId, data }, "record"? }`                                     |
| `record-hooks`                                                    | `{ "when": "created", "record": {...}, "previous"?, "changed"?, "changes"?, "file"? }`             |
| `label-formats`                                                   | `{ "kind", "record": {...}, "template": { widthMm, heightMm } }`                                   |
| `barcode-formats`                                                 | `{ "value": "..." }` to draw, `{ "text": "..." }` to read a scan                                   |
| `storage-rules`                                                   | `{ "sample": {...}, "to": { path, box, temperatureC, capacity, held, ... }, "from"? }`             |
| `table-cells`, `field-types`                                      | declared, not coded: `{}` shows the look; `{ "value": "..." }` checks a value against a field type |
| `pages`, `settings-pages`, `dashboard-widgets`, `report-sections` | `{}`: checks the bundle is in the package; `preview` runs it                                       |

## 2. Run them

```sh
sheetbase-plugin points                      # every kind, and how this plugin uses it
sheetbase-plugin test my-plugin              # every example; lists items no example runs
sheetbase-plugin try checks readings-present # the first example for that item
sheetbase-plugin try record-hooks title-and-owner \
    --input '{"when":"created","record":{...}}' --save --expect   # keep it as an example
sheetbase-plugin dev my-plugin               # test again on every save
sheetbase-plugin preview my-plugin           # pages and screens in the sandboxed frame
```

An answer is judged by the same rules Sheetbase applies, so a wrong shape shows
here: `✗ hits[0] has "title", which Sheetbase does not read`, `✗ requests[0] asks
for evil.example.com, which is not one of the hosts declared`. A plugin that calls
the app (`host_call`) needs a fake answer under `host`, keyed by tool name
(`"sheetbase.lab.act:list_compound_lots"` for one action of `sheetbase.lab.act`);
without it the example says which call had no answer.

## 3. Live

The live link needs an administrator and a developer:

1. **Administrator, in a test workspace:** Settings → Workspace → Plugins → Live
   link → Switch on (1 hour to 30 days; it switches itself off, and every plugin
   that came in through it, at the end). From a terminal:
   `sheetbase-plugin link on --to https://<your sheetbase> --hours 24` with an
   `admin:write` token.
2. **Developer:** make a personal token under your profile with only the
   `plugins:dev` scope. You must be able to manage plugins in that workspace.
3. From the plugin's folder:

```sh
export SHEETBASE_TOKEN=sbk_…
sheetbase-plugin dev my-plugin --to https://<your sheetbase>
```

Every save is checked, packed, installed and switched on. The terminal shows what
the plugin adds, which web hosts and packages it asks for, and then each call the
plugin gets in the app: ✓ or ✗, how long it took, the error, and what it printed.
The app reads a workspace's save hooks (`record-hooks`) at most every 10 seconds, so
allow that long after a save before trying one. If an example fails, the plugin still
goes live and the terminal says which example failed.

The link is refused on an install that signs every visitor in (the public demo, or
`SHEETBASE_DEV_AUTH_FREE=true` on a laptop): anyone could switch it on, so the server
answers `403 dev_link_unavailable` and the dialog says so. Two ways to run it:

- **On your own machine**, in `.env.local`, add `SHEETBASE_LIVE_LINK_THIS_MACHINE=true`
  and restart the dev server (it is read once at start). Then switch the link on in
  Settings → Workspace → Plugins → Live link, make the `plugins:dev` token under your
  profile, and push to `http://localhost:3000`.
  It only counts when the app's address is `localhost` or `127.0.0.1`, the request
  names this machine, and nothing forwarded it, so it does nothing on a server.
  Don't open the dev server to your network while it is on.
- **With real sign-in** (recommended for a shared test install): set
  `SHEETBASE_DEV_AUTH_FREE=false`, `EMAIL_LOGIN_ENABLED=true` and SMTP settings, and sign in
  with the email link.

What the link will not do: work while the workspace has it switched off; work
without the `plugins:dev` token (a browser session is refused); replace a plugin
an administrator installed the normal way (`409 reviewed_install`: remove it, or
give your copy another `id`); or leave anything running after it ends.

### Python needs a runner

Your plugin's Python runs in a separate runner, not in the app. Without one a call
answers "Python runner is unavailable". On your own machine, from a clone, with Python 3:

```sh
export PIPELINE_PYTHON_RUNNER_TOKEN=$(openssl rand -hex 24)   # 32+ characters
PIPELINE_PYTHON_RUNNER_HOST=127.0.0.1 PIPELINE_PYTHON_RUNNER_PORT=3003 \
  node scripts/pipeline-python-direct.mjs
```

and in `.env.local`, with the same token, then restart the dev server:

```sh
PIPELINE_PYTHON_RUNNER_URL=http://127.0.0.1:3003
PIPELINE_PYTHON_RUNNER_TOKEN=<the same token>
```

The runner needs nothing else: Sheetbase sends it the plugin SDK with each call, so
`pip install sheetbase-plugin` is only for the command-line tool. It does not isolate
plugins; use it only for your own code (see
[Without Docker](../operations/pipeline-python.md#without-docker-disposable-demos-only)).

## 4. Install the normal way

`sheetbase-plugin install my-plugin --to https://<your sheetbase>` with an
`admin:write` token sends it once. It stays switched off until an administrator
reviews what it adds and the permissions and hosts it asks for (Settings →
Workspace → Plugins). `--check` only reports what it would add.
