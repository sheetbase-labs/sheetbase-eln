"""Run a plugin that lives at an address, the way Sheetbase does.

A plugin with ``"remote": {"url": ...}`` in plugin.json keeps its code in a
service of its own, in any language. Sheetbase posts each call to that address,
signed, and the service answers with rows. This module is the same call made
from your machine, so ``sheetbase-plugin test`` and ``try`` work on it, and so a
service written in Go or Java can be checked against the real wire format.

The wire format (protocol 1):

* ``POST <url>`` with a JSON body ``{protocol, plugin, workspace, kind, entry,
  input, inputs, encoding?, contract?}``;
* headers ``x-sheetbase-timestamp`` (unix seconds), ``x-sheetbase-nonce`` (once
  only), ``x-sheetbase-signature`` (``v1=`` and the hex HMAC-SHA256, keyed by the
  plugin's signing key, of ``v1\\n<timestamp>\\n<nonce>\\nPOST\\n<path>\\n<sha256 of body>``),
  ``x-sheetbase-plugin`` and ``x-sheetbase-workspace``;
* the answer is ``200`` with ``{"rows": [...], "logs": [...]}``; ``422`` with
  ``{"error": "..."}`` is the plugin refusing the call.
"""
import hashlib
import hmac
import json
import os
import secrets
import time
import urllib.error
import urllib.request

PROTOCOL = 1
TIMEOUT_SECONDS = 30
SECRET_VARIABLE = "SHEETBASE_PLUGIN_SECRET"
URL_VARIABLE = "SHEETBASE_PLUGIN_URL"


class RemoteError(Exception):
    """The address could not be reached or answered something Sheetbase would not accept."""


def new_secret():
    """A signing key for local runs. The real one is made by Sheetbase when the plugin is installed."""
    return "sbsk_" + secrets.token_urlsafe(32)


def canonical(timestamp, nonce, path, body):
    digest = hashlib.sha256(body).hexdigest()
    return f"v1\n{timestamp}\n{nonce}\nPOST\n{path}\n{digest}".encode("utf-8")


def sign(secret, path, body, plugin, workspace, now=None, nonce=None):
    """The headers Sheetbase sends with one call."""
    timestamp = str(int(now if now is not None else time.time()))
    nonce = nonce or secrets.token_hex(16)
    signature = hmac.new(secret.encode("utf-8"), canonical(timestamp, nonce, path, body), hashlib.sha256).hexdigest()
    return {
        "content-type": "application/json",
        "x-sheetbase-protocol": str(PROTOCOL),
        "x-sheetbase-timestamp": timestamp,
        "x-sheetbase-nonce": nonce,
        "x-sheetbase-signature": f"v1={signature}",
        "x-sheetbase-plugin": plugin,
        "x-sheetbase-workspace": workspace,
    }


def find_secret(folder=None, given=None):
    """The signing key for local runs: ``--secret``, the environment, or ``.env`` in the plugin folder."""
    if given:
        return given
    if os.environ.get(SECRET_VARIABLE):
        return os.environ[SECRET_VARIABLE]
    if folder:
        path = os.path.join(folder, ".env")
        if os.path.exists(path):
            with open(path, encoding="utf-8") as handle:
                for line in handle:
                    name, _, value = line.strip().partition("=")
                    if name == SECRET_VARIABLE and value:
                        return value.strip().strip("'\"")
    return None


class RemoteHost:
    """Stands in for ``host.py``: every ``call_*`` goes to the address instead of running Python."""

    def __init__(self, url, secret, plugin="local", workspace="local"):
        self.url = url
        self.secret = secret
        self.plugin = plugin
        self.workspace = workspace

    def install(self, files):  # nothing to load: the code is at the address
        return None

    def _call(self, kind, entry, input_=None, inputs=None, **more):
        path = "/" + self.url.split("://", 1)[-1].partition("/")[2]
        body = json.dumps(
            {
                "protocol": PROTOCOL,
                "plugin": self.plugin,
                "workspace": self.workspace,
                "kind": kind,
                "entry": entry,
                "input": input_ if input_ is not None else {},
                "inputs": inputs if inputs is not None else {},
                **more,
            },
            default=str,
        ).encode("utf-8")
        headers = sign(self.secret, path.rstrip("/") or "/", body, self.plugin, self.workspace)
        request = urllib.request.Request(self.url, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
                raw = response.read()
        except urllib.error.HTTPError as error:
            text = error.read().decode("utf-8", "replace")
            try:
                message = json.loads(text).get("error")
                message = message.get("message") if isinstance(message, dict) else message
            except ValueError:
                message = None
            if error.code in (401, 403):
                raise RemoteError(
                    "The address refused the signed request. Its signing key is not the one this run used "
                    f"(set {SECRET_VARIABLE} to the key the service was started with)."
                ) from None
            if error.code in (400, 422):
                from . import PluginError

                raise PluginError(message or "The plugin refused that.") from None
            raise RemoteError(f"The address answered with an error ({error.code}). {message or ''}".strip()) from None
        except (urllib.error.URLError, TimeoutError, OSError) as error:
            raise RemoteError(f"The address couldn't be reached ({getattr(error, 'reason', error)}). Is the service running?") from None
        try:
            answer = json.loads(raw)
        except ValueError:
            raise RemoteError("The address answered, but not with JSON.") from None
        rows = answer.get("rows") if isinstance(answer, dict) else None
        if not isinstance(rows, list) or not all(isinstance(r, dict) for r in rows):
            raise RemoteError("The address answered, but not in the shape Sheetbase expects: a JSON object with a list called rows.")
        for line in answer.get("logs") or []:
            print(f"    printed: {line}")
        return rows

    # The same names and shapes as host.py ---------------------------------

    def call_operation(self, entry, value):
        rows = self._call("operation", entry, value)
        return rows[0] if rows else {}

    def call_analysis(self, entry, rows):
        return self._call("analysis", entry, {}, {"data": rows})

    def call_screen(self, entry, payload):
        rows = self._call("screen", entry, payload)
        if not rows:
            raise TypeError("A screen function returns a dictionary with a view.")
        return rows[0]

    def call_column(self, entry, rows):
        answer = self._call("column", entry, {}, {"data": rows})
        return answer[0] if answer else {"values": []}

    def call_action(self, entry, payload):
        rows = self._call("action", entry, payload)
        return rows[0] if rows else {}

    def call_step(self, entry, tables, value):
        return self._call("step", entry, value, tables)

    def call_rows(self, entry, value):
        return self._call("rows", entry, value)

    def call_file_rows(self, entry, value):
        return self._call("file-rows", entry, value)

    def call_file_value(self, entry, value):
        return self._call("file-value", entry, value)

    def call_export(self, entry, rows, options, encoding):
        return self._call("export", entry, options, {"data": rows}, encoding=encoding)

    def call_check(self, entry, rows):
        return self._call("check", entry, {}, {"data": rows})
