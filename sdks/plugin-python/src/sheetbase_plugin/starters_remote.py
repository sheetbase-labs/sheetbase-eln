"""Starters for a plugin whose logic runs at an address, in a language other than Python.

``sheetbase-plugin init my-plugin --language node`` (or ``go``) makes a folder
with a small service that checks Sheetbase's signature, runs your function and
answers, next to the ``plugin.json`` that declares it. The service uses only the
language's standard library.
"""
import json

from . import remote as wire
from .starters import STARTER_NOTE, slug_of, title_of

LANGUAGES = {
    "node": ("Node.js 20.6 or newer", "server.mjs"),
    "go": ("Go 1.21 or newer", "main.go"),
}
ALIASES = {"js": "node", "javascript": "node", "nodejs": "node", "golang": "go"}

DEFAULT_PORT = 8080
ROUTE = "/sheetbase"


def resolve_language(name):
    key = (name or "").strip().lower()
    key = ALIASES.get(key, key)
    return key if key in LANGUAGES else None


def _manifest(slug, name, schema_path):
    manifest = {}
    if schema_path:
        manifest["$schema"] = schema_path
    manifest.update(
        {
            "id": f"local.{slug}",
            "name": name,
            "version": "0.1.0",
            "description": f"{STARTER_NOTE} Describe what {name} adds, in a sentence.",
            "remote": {"url": f"http://localhost:{DEFAULT_PORT}{ROUTE}"},
            "provides": {
                "operations": [
                    {
                        "id": "greet",
                        "title": "Greet someone",
                        "description": "Greets a person by name. Say here what it does and when to use it: the assistant reads this to decide.",
                        "access": "read",
                        "inputs": [{"name": "name", "type": "text", "required": True}],
                        "outputs": [{"name": "greeting", "type": "text", "required": True}],
                        "run": "ops:greet",
                    }
                ]
            },
            "examples": [{"operation": "greet", "input": {"name": "Ada"}, "output": {"greeting": "Hello, Ada!"}}],
        }
    )
    return manifest


NODE_SERVER = r'''// A Sheetbase plugin that runs at your own address. No packages needed.
//
//   node --env-file=.env server.mjs
//
// Sheetbase posts each call here, signed with the plugin's key. This file checks
// the signature, runs the function named by the `run` in plugin.json and answers
// with rows. Change the functions in `handlers`; keep the rest.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

const PORT = Number(process.env.PORT ?? 8080)
const ROUTE = process.env.SHEETBASE_PLUGIN_ROUTE ?? '/sheetbase'
const WINDOW_SECONDS = 300

/** Throw this to refuse a call; the person sees the message as written. */
export class Refuse extends Error {}

/**
 * Your functions. The key is the `run` name in plugin.json. A function gets
 * `{ kind, entry, input, inputs, plugin, workspace }` and answers with an object
 * (one row) or an array of objects (rows).
 */
export const handlers = {
  'ops:greet': ({ input }) => {
    const name = String(input.name ?? '').trim()
    if (!name) throw new Refuse('Give a name to greet.')
    return { greeting: `Hello, ${name}!` }
  },
}

const sha256 = (text) => createHash('sha256').update(text).digest('hex')
const seen = new Map() // nonce -> when it stops mattering

/** Is this request from Sheetbase, fresh, and new? Returns an error text, or null. */
export function check(secret, { path, body, headers, now = Date.now() }) {
  const timestamp = headers['x-sheetbase-timestamp']
  const nonce = headers['x-sheetbase-nonce']
  const given = headers['x-sheetbase-signature']
  if (!secret) return 'this service has no SHEETBASE_PLUGIN_SECRET'
  if (!timestamp || !nonce || !given?.startsWith('v1=')) return 'missing signature'
  const seconds = Number(timestamp)
  if (!Number.isInteger(seconds) || Math.abs(now / 1000 - seconds) > WINDOW_SECONDS)
    return 'timestamp outside the window'
  const expected = createHmac('sha256', secret)
    .update(`v1\n${timestamp}\n${nonce}\nPOST\n${path}\n${sha256(body)}`)
    .digest('hex')
  const a = Buffer.from(expected)
  const b = Buffer.from(given.slice(3))
  if (a.length !== b.length || !timingSafeEqual(a, b)) return 'bad signature'
  for (const [key, until] of seen) if (until < now) seen.delete(key)
  if (seen.has(nonce)) return 'request already used'
  seen.set(nonce, now + (WINDOW_SECONDS + 5) * 1000)
  return null
}

/** Runs one call and returns [status, answer]. */
export async function handle(secret, request) {
  const problem = check(secret, request)
  if (problem) return [401, { error: problem }]
  let call
  try {
    call = JSON.parse(request.body)
  } catch {
    return [400, { error: 'The body is not JSON.' }]
  }
  const run = handlers[call.entry]
  if (!run) return [422, { error: `This service has no function called ${call.entry}.` }]
  const logs = []
  try {
    const result = await run({ ...call, log: (line) => logs.push(String(line)) })
    const rows = Array.isArray(result) ? result : [result ?? {}]
    return [200, { rows, logs }]
  } catch (error) {
    if (error instanceof Refuse) return [422, { error: error.message }]
    console.error(error)
    return [500, { error: 'The function failed.' }]
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  createServer((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', async () => {
      const path = new URL(req.url ?? '/', 'http://x').pathname
      const [status, answer] =
        req.method === 'POST' && path === ROUTE
          ? await handle(process.env.SHEETBASE_PLUGIN_SECRET, {
              path,
              body: Buffer.concat(chunks).toString('utf8'),
              headers: req.headers,
            })
          : [404, { error: 'Not found.' }]
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(answer))
    })
  }).listen(PORT, () => console.log(`Listening on :${PORT}${ROUTE}`))
}
'''

NODE_TEST = r'''import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import { test } from 'node:test'

import { handle } from './server.mjs'

const secret = 'sbsk_test'

function signed(body, nonce, now = Date.now()) {
  const timestamp = String(Math.floor(now / 1000))
  const digest = createHash('sha256').update(body).digest('hex')
  const signature = createHmac('sha256', secret)
    .update(`v1\n${timestamp}\n${nonce}\nPOST\n/sheetbase\n${digest}`)
    .digest('hex')
  return {
    path: '/sheetbase',
    body,
    headers: {
      'x-sheetbase-timestamp': timestamp,
      'x-sheetbase-nonce': nonce,
      'x-sheetbase-signature': `v1=${signature}`,
    },
  }
}

const call = (input) =>
  JSON.stringify({ protocol: 1, kind: 'operation', entry: 'ops:greet', input, inputs: {} })

test('greets', async () => {
  const [status, answer] = await handle(secret, signed(call({ name: 'Ada' }), 'n1'))
  assert.equal(status, 200)
  assert.deepEqual(answer.rows, [{ greeting: 'Hello, Ada!' }])
})

test('refuses with a message', async () => {
  const [status, answer] = await handle(secret, signed(call({ name: ' ' }), 'n2'))
  assert.equal(status, 422)
  assert.equal(answer.error, 'Give a name to greet.')
})

test('refuses a bad signature, an old request and a request played again', async () => {
  const bad = signed(call({ name: 'Ada' }), 'n3')
  bad.body = call({ name: 'Eve' })
  assert.equal((await handle(secret, bad))[0], 401)
  assert.equal((await handle(secret, signed(call({ name: 'A' }), 'n4', Date.now() - 600_000)))[0], 401)
  const once = signed(call({ name: 'Ada' }), 'n5')
  assert.equal((await handle(secret, once))[0], 200)
  assert.equal((await handle(secret, once))[0], 401)
})
'''

GO_SERVER = r'''// A Sheetbase plugin that runs at your own address. Standard library only.
//
//	set -a; . ./.env; set +a; go run .
//
// Sheetbase posts each call here, signed with the plugin's key. This file checks
// the signature, runs the function named by the `run` in plugin.json and answers
// with rows. Change the functions in `handlers`; keep the rest.
package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

const windowSeconds = 300

// Call is what Sheetbase sends.
type Call struct {
	Protocol  int            `json:"protocol"`
	Plugin    string         `json:"plugin"`
	Workspace string         `json:"workspace"`
	Kind      string         `json:"kind"`
	Entry     string         `json:"entry"`
	Input     map[string]any `json:"input"`
	Inputs    map[string]any `json:"inputs"`
}

// Refuse is an error the person sees as written.
type Refuse struct{ Message string }

func (r Refuse) Error() string { return r.Message }

// handlers are your functions. The key is the `run` name in plugin.json. A function
// answers with a map (one row) or a []map[string]any (rows).
var handlers = map[string]func(Call) (any, error){
	"ops:greet": func(c Call) (any, error) {
		name, _ := c.Input["name"].(string)
		name = strings.TrimSpace(name)
		if name == "" {
			return nil, Refuse{"Give a name to greet."}
		}
		return map[string]any{"greeting": "Hello, " + name + "!"}, nil
	},
}

var (
	mu   sync.Mutex
	seen = map[string]time.Time{}
)

// verify says why a request is not from Sheetbase, or "" when it is fresh, signed and new.
func verify(secret, path string, body []byte, h http.Header, now time.Time) string {
	timestamp, nonce, given := h.Get("x-sheetbase-timestamp"), h.Get("x-sheetbase-nonce"), h.Get("x-sheetbase-signature")
	if secret == "" {
		return "this service has no SHEETBASE_PLUGIN_SECRET"
	}
	if timestamp == "" || nonce == "" || !strings.HasPrefix(given, "v1=") {
		return "missing signature"
	}
	seconds, err := strconv.ParseInt(timestamp, 10, 64)
	if err != nil || now.Unix()-seconds > windowSeconds || seconds-now.Unix() > windowSeconds {
		return "timestamp outside the window"
	}
	digest := sha256.Sum256(body)
	mac := hmac.New(sha256.New, []byte(secret))
	fmt.Fprintf(mac, "v1\n%s\n%s\nPOST\n%s\n%s", timestamp, nonce, path, hex.EncodeToString(digest[:]))
	expected := hex.EncodeToString(mac.Sum(nil))
	if subtle.ConstantTimeCompare([]byte(expected), []byte(strings.TrimPrefix(given, "v1="))) != 1 {
		return "bad signature"
	}
	mu.Lock()
	defer mu.Unlock()
	for key, until := range seen {
		if until.Before(now) {
			delete(seen, key)
		}
	}
	if _, used := seen[nonce]; used {
		return "request already used"
	}
	seen[nonce] = now.Add((windowSeconds + 5) * time.Second)
	return ""
}

// run answers one request: the status and the JSON to send back.
func run(secret, path string, body []byte, h http.Header, now time.Time) (int, any) {
	if problem := verify(secret, path, body, h, now); problem != "" {
		return http.StatusUnauthorized, map[string]string{"error": problem}
	}
	var call Call
	if err := json.Unmarshal(body, &call); err != nil {
		return http.StatusBadRequest, map[string]string{"error": "The body is not JSON."}
	}
	handler, ok := handlers[call.Entry]
	if !ok {
		return http.StatusUnprocessableEntity, map[string]string{"error": "This service has no function called " + call.Entry + "."}
	}
	result, err := handler(call)
	var refusal Refuse
	if errors.As(err, &refusal) {
		return http.StatusUnprocessableEntity, map[string]string{"error": refusal.Message}
	}
	if err != nil {
		log.Println(err)
		return http.StatusInternalServerError, map[string]string{"error": "The function failed."}
	}
	rows, isList := result.([]map[string]any)
	if !isList {
		rows = []map[string]any{}
		if one, isMap := result.(map[string]any); isMap {
			rows = append(rows, one)
		}
	}
	return http.StatusOK, map[string]any{"rows": rows, "logs": []string{}}
}

func main() {
	route := os.Getenv("SHEETBASE_PLUGIN_ROUTE")
	if route == "" {
		route = "/sheetbase"
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	http.HandleFunc(route, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, `{"error":"Not found."}`, http.StatusNotFound)
			return
		}
		body, err := io.ReadAll(io.LimitReader(r.Body, 64<<20))
		if err != nil {
			http.Error(w, `{"error":"Could not read the body."}`, http.StatusBadRequest)
			return
		}
		status, answer := run(os.Getenv("SHEETBASE_PLUGIN_SECRET"), r.URL.Path, body, r.Header, time.Now())
		w.Header().Set("content-type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(answer)
	})
	log.Printf("Listening on :%s%s", port, route)
	log.Fatal(http.ListenAndServe(":"+port, nil))
}
'''

GO_TEST = r'''package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"testing"
	"time"
)

const testSecret = "sbsk_test"

func signed(body, nonce string, now time.Time) http.Header {
	timestamp := fmt.Sprint(now.Unix())
	digest := sha256.Sum256([]byte(body))
	mac := hmac.New(sha256.New, []byte(testSecret))
	fmt.Fprintf(mac, "v1\n%s\n%s\nPOST\n/sheetbase\n%s", timestamp, nonce, hex.EncodeToString(digest[:]))
	h := http.Header{}
	h.Set("x-sheetbase-timestamp", timestamp)
	h.Set("x-sheetbase-nonce", nonce)
	h.Set("x-sheetbase-signature", "v1="+hex.EncodeToString(mac.Sum(nil)))
	return h
}

func call(name string) string {
	return `{"protocol":1,"kind":"operation","entry":"ops:greet","input":{"name":"` + name + `"},"inputs":{}}`
}

func TestGreets(t *testing.T) {
	now := time.Now()
	status, answer := run(testSecret, "/sheetbase", []byte(call("Ada")), signed(call("Ada"), "n1", now), now)
	rows := answer.(map[string]any)["rows"].([]map[string]any)
	if status != 200 || rows[0]["greeting"] != "Hello, Ada!" {
		t.Fatalf("got %d %v", status, answer)
	}
}

func TestRefusesWithAMessage(t *testing.T) {
	now := time.Now()
	status, answer := run(testSecret, "/sheetbase", []byte(call(" ")), signed(call(" "), "n2", now), now)
	if status != 422 || answer.(map[string]string)["error"] != "Give a name to greet." {
		t.Fatalf("got %d %v", status, answer)
	}
}

func TestRefusesBadOldAndRepeatedRequests(t *testing.T) {
	now := time.Now()
	if status, _ := run(testSecret, "/sheetbase", []byte(call("Eve")), signed(call("Ada"), "n3", now), now); status != 401 {
		t.Fatalf("a changed body got %d", status)
	}
	if status, _ := run(testSecret, "/sheetbase", []byte(call("Ada")), signed(call("Ada"), "n4", now.Add(-10*time.Minute)), now); status != 401 {
		t.Fatalf("an old request got %d", status)
	}
	h := signed(call("Ada"), "n5", now)
	if status, _ := run(testSecret, "/sheetbase", []byte(call("Ada")), h, now); status != 200 {
		t.Fatalf("a fresh request got %d", status)
	}
	if status, _ := run(testSecret, "/sheetbase", []byte(call("Ada")), h, now); status != 401 {
		t.Fatalf("a repeated request got %d", status)
	}
}
'''


def _readme(name, language):
    needs, _ = LANGUAGES[language]
    run = (
        "node --env-file=.env server.mjs        # start the service on :8080\nnode --test                              # its own tests"
        if language == "node"
        else "set -a; . ./.env; set +a; go run .   # start the service on :8080\ngo test ./...                           # its own tests"
    )
    return f"""# {name}

A Sheetbase plugin whose code runs in your own service ({needs}), not in Sheetbase's
Python sandbox. `plugin.json` declares what it adds, exactly as for any plugin; the
`remote.url` says where Sheetbase should call.

```sh
{run}

sheetbase-plugin validate .       # check plugin.json
sheetbase-plugin test .           # call your running service with the examples in plugin.json
sheetbase-plugin try operation greet --input '{{"name":"Grace"}}'
sheetbase-plugin pack .           # the .sbplugin an administrator adds in Settings > Workspace > Plugins
```

`.env` holds a key for trying it here. When an administrator adds the plugin,
Sheetbase makes the real signing key and shows it once; put that in your deployed
service as `SHEETBASE_PLUGIN_SECRET`.

## Before you deploy

* Change `remote.url` in plugin.json to your service's public https address.
* An administrator approves the address when they add the plugin. An address on a
  private network is refused until they allow it for this plugin.
* Sheetbase signs every request and your service must check it: this starter does,
  including a five-minute window and a once-only request id, so a copied request
  cannot be played again.
* A call that takes longer than 30 seconds is stopped (an administrator can change
  that), and a service that keeps failing is skipped for half a minute. Do slow work
  in the background and answer quickly.

The wire format: docs/development/plugins-any-language.md.
"""


def remote_starter_files(language, folder, schema=None):
    """The files of an outside-address starter, as {path: text}."""
    key = resolve_language(language)
    if key is None:
        raise KeyError(language)
    slug = slug_of(folder)
    name = title_of(slug)
    from .starters import _relative

    manifest = _manifest(slug, name, _relative(schema, folder))
    files = {"plugin.json": json.dumps(manifest, indent=2, ensure_ascii=False) + "\n"}
    if key == "node":
        files["server.mjs"] = NODE_SERVER
        files["server.test.mjs"] = NODE_TEST
        files["package.json"] = json.dumps(
            {
                "name": slug,
                "private": True,
                "type": "module",
                "scripts": {"start": "node --env-file=.env server.mjs", "test": "node --test"},
            },
            indent=2,
        ) + "\n"
    else:
        files["main.go"] = GO_SERVER
        files["main_test.go"] = GO_TEST
        files["go.mod"] = f"module {slug.replace('-', '_')}\n\ngo 1.21\n"
    files[".env"] = f"{wire.SECRET_VARIABLE}={wire.new_secret()}\nPORT={DEFAULT_PORT}\n"
    files[".gitignore"] = ".env\nnode_modules/\n"
    files["README.md"] = _readme(name, key)
    return files
