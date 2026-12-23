# A plugin in any language

A plugin can run its logic at an address you run, written in any language: Node,
Go, Java, R, Rust, anything that can answer an HTTPS request. It declares the same
things as a Python plugin (operations, analyses, screens, hooks, parsers and the
rest), is reviewed the same way and has the same permissions. Only where the code
runs changes.

## Start one

```bash
sheetbase-plugin init my-plugin --language node   # or go
cd my-plugin
node server.mjs                                    # starts at http://localhost:8080/sheetbase
sheetbase-plugin test --remote http://localhost:8080/sheetbase
```

`init` writes `plugin.json` with `"remote": { "url": … }`, a small service with
one operation (`greet`), its test, and a `.env` holding a signing key for local
runs (`SHEETBASE_PLUGIN_SECRET`, ignored by git). `validate`, `test`, `try`, `dev`
and `run` take `--remote <url>` and `--secret <key>` and call your service with
signed requests, so a local run checks the same declarations, examples and
answers as for a Python plugin.

## Install it

Change `remote.url` to the public address and pack it. Adding the plugin in
Settings → Workspace → Plugins shows the administrator **where it runs** and that
**the data a call needs is sent to that address**. After adding it, a one-time
**signing key** (`sbsk_…`) is shown. Put it in your service's environment. Only a
sealed copy is kept, so a lost key is replaced with **Make a new key** in
**Address settings**.

An address on a private network (`localhost`, `10.x`, `192.168.x`, …) is refused
until an administrator ticks **Allow an address on a private network** in Address
settings. Cloud-metadata addresses are never allowed. Redirects are never followed.
An update that moves the plugin to another address gets a new key and loses that
permission until it is given again.

## What your service receives

`POST <url>` with a JSON body:

```json
{
  "protocol": 1,
  "plugin": "my-plugin",
  "workspace": "…",
  "kind": "operation",
  "entry": "ops:greet",
  "input": { "name": "Ada" },
  "inputs": null
}
```

`kind` is one of `operation`, `analysis`, `screen`, `column`, `action`, `step`,
`rows`, `file-rows`, `file-value`, `export`, `check`. `entry` is the `run` value
you declared. `input` and `inputs` hold the same rows a Python function would be
given.

Answer `200` with `{ "rows": [ { … } ], "logs": ["…"] }`. Answer `422` (or `400`)
with `{ "error": "Give a name to greet." }` to refuse: the person sees your text
and it is not counted as a failure. `401` or `403` means your service rejected
the key.

### Check the signature

Every request carries `x-sheetbase-protocol`, `x-sheetbase-timestamp`,
`x-sheetbase-nonce`, `x-sheetbase-signature`, `x-sheetbase-plugin` and
`x-sheetbase-workspace`. The signature is `v1=` plus the hex HMAC-SHA256, keyed by
the signing key, of these lines joined by `\n`:

```
v1
<timestamp>
<nonce>
POST
<request path>
<sha256 hex of the raw body>
```

Reject a request that does not match (compare in constant time), whose timestamp
is more than 300 seconds from your clock, or whose nonce you have already seen
(keep nonces for 10 minutes). The generated starters do all three.

## Host calls

A plugin may ask the app to do something for it (read a record, run a search). The
service puts the request in `__host_calls__` in its answer; the app performs it
under the plugin's permissions and calls again with the results in
`input.__host__`. This is the same replay protocol as for Python plugins, carried
as ordinary data, so any language can use it.

## Limits and failure

- Permissions are exactly those of a sandboxed plugin: the same scopes, and a write
  still waits for a person's confirmation or the agent policy. Being at an
  address gives no extra reach.
- The call times out after 30 seconds unless an administrator sets the plugin's
  time limit. Data and row limits are the plugin's limits.
- After three failures in a row the app stops calling the address for 30 seconds
  and answers at once ("isn't answering"), so a slow or down service never holds
  up someone's work. Everything else keeps working.
- Calls are logged like any plugin call (Settings → Plugins → Logs).

## Why not R in the sandbox

The sandbox is a Python runner: a worker that imports `module:function`, with
pip packages built into an image, no network and replayed host calls. R would
need its own image, package installer, worker and security review, and none of it
reuses the Python path. An R plugin runs at an address instead (for example with
`plumber`), using the contract above.

## Who can change it

Allowing a private network and making a new signing key widen what a plugin can
reach, so only a person can do them (session or personal token). They are not
offered to the assistant, MCP tools or pipelines, which can only tighten
permissions.
