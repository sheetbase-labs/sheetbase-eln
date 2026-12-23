"""Send a plugin to a running Sheetbase: once (``install``) or on every save (``dev --to``).

The live link needs two things an administrator controls:

* the workspace has the live link switched on (Settings › Workspace › Plugins,
  or ``sheetbase-plugin link on``); it switches itself off again after the
  hours the administrator chose;
* a personal token with the ``plugins:dev`` scope (``admin:write`` for the
  commands an administrator runs: ``install`` and ``link``).

The token is read from ``--token`` or the ``SHEETBASE_TOKEN`` environment
variable and is never printed. Only the standard library is used.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

from .package import check_package, pack, read_folder

TIMEOUT_SECONDS = 60


class LinkError(Exception):
    """The app said no, or could not be reached; the message says what to do."""

    def __init__(self, message, code=None, status=None, problems=None):
        super().__init__(message)
        self.code = code
        self.status = status
        self.problems = problems or []


def base_address(address):
    """``https://lab.example/`` or ``lab.example`` -> ``https://lab.example``."""
    address = (address or "").strip().rstrip("/")
    if not address:
        raise LinkError("Say where Sheetbase is: --to https://your-sheetbase.example")
    if "://" not in address:
        address = ("http://" if address.startswith(("localhost", "127.0.0.1")) else "https://") + address
    return address


REFRESH_SECONDS = 240


class Token:
    """A personal token as the user holds it (``sb_…``), exchanged for the short-lived one the app wants.

    Anything else (a short-lived token you already have) is used as it is. The exchange is repeated before it runs out.
    """

    def __init__(self, base, secret, scopes):
        self.base, self.secret, self.scopes = base, secret, list(scopes)
        self._value, self._at = None, 0.0
        self.exchangeable = secret.startswith("sb_")

    def get(self, force=False):
        if not self.exchangeable:
            return self.secret
        if force or self._value is None or time.time() - self._at > REFRESH_SECONDS:
            answer = request(self.base, None, "POST", "/api/token", {"credential": self.secret, "scopes": self.scopes})
            self._value, self._at = answer["token"], time.time()
        return self._value


def token_from(args_token, base=None, scopes=("plugins:dev",)):
    token = args_token or os.environ.get("SHEETBASE_TOKEN")
    if not token:
        raise LinkError(
            "Give a personal token: --token, or the SHEETBASE_TOKEN environment variable. "
            "Make one in Sheetbase under your profile with the plugins:dev scope."
        )
    return Token(base, token.strip(), scopes)


def request(base, token, method, path, body=None, content_type="application/octet-stream"):
    """One call to the app. Returns the decoded JSON; raises ``LinkError`` for any problem.

    ``token`` is a ``Token`` (exchanged as needed), a ready bearer string, or ``None``.
    """
    if isinstance(token, Token):
        try:
            return _send(base, token.get(), method, path, body, content_type)
        except LinkError as error:
            if error.status != 401 or not token.exchangeable:
                raise
            return _send(base, token.get(force=True), method, path, body, content_type)
    return _send(base, token, method, path, body, content_type)


def _send(base, bearer, method, path, body, content_type):
    data = body if isinstance(body, (bytes, type(None))) else json.dumps(body).encode("utf-8")
    if isinstance(body, (dict, list)):
        content_type = "application/json"
    req = urllib.request.Request(
        base + path,
        data=data,
        method=method,
        headers={"Content-Type": content_type, "Accept": "application/json", **({"Authorization": f"Bearer {bearer}"} if bearer else {})},
    )
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as response:
            raw = response.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as error:
        try:
            detail = json.loads(error.read()).get("error", {})
        except ValueError:
            detail = {}
        raise LinkError(
            detail.get("message") or f"Sheetbase answered {error.code}.",
            code=detail.get("code"),
            status=error.code,
            problems=detail.get("problems"),
        ) from None
    except (urllib.error.URLError, OSError) as error:
        raise LinkError(f"Could not reach {base}: {getattr(error, 'reason', error)}") from None


def _summary(plugin):
    adds = []
    for add in plugin.get("adds", []):
        adds.append(f"{add['point']}: {', '.join(item['id'] for item in add['items'])}")
    return adds


def _warnings(plugin):
    notes = []
    python = plugin.get("python") or {}
    if python.get("network"):
        notes.append(f"may reach the network: {', '.join(python['network'])}")
    if python.get("requirements"):
        notes.append(f"installs packages: {', '.join(python['requirements'])}")
    remote = plugin.get("remote")
    if remote:
        notes.append(f"runs at {remote['url']}; an administrator approves that address")
        if remote.get("private"):
            notes.append("that address is on a private network: an administrator has to allow it in Settings › Workspace › Plugins › Address settings, or use an https address that is reachable from Sheetbase")
    if plugin.get("permissions"):
        notes.append(f"asks for permissions: {', '.join(plugin['permissions'])}")
    return notes


def key_lines(answer):
    """What to tell the developer about a new signing key. It is shown once and is never kept in the clear."""
    secret = answer.get("remoteSecret")
    if not secret:
        return []
    return [
        f"signing key (shown once): {secret}",
        "Give it to your service as SHEETBASE_PLUGIN_SECRET so it can check requests came from Sheetbase.",
    ]


def send_dev(base, token, files):
    """Pack and send the plugin through the live link; returns the app's answer."""
    return request(base, token, "POST", "/api/plugins/dev", pack(files))


def format_log(log):
    mark = "✓" if log.get("ok") else "✗"
    line = f"  {mark} {log.get('kind', '')} {log.get('entry', '')} ({log.get('duration_ms', 0)} ms)"
    if log.get("error"):
        line += f"\n      {log['error']}"
    for text in log.get("output") or []:
        line += f"\n      | {text}"
    return line


def _stamp(folder):
    stamp = {}
    for root, dirs, names in os.walk(folder):
        dirs[:] = [d for d in dirs if d not in ("__pycache__", ".git", ".venv", "node_modules")]
        for name in names:
            full = os.path.join(root, name)
            try:
                stamp[full] = os.stat(full).st_mtime_ns
            except OSError:
                pass
    return stamp


def watch(folder, base, token, once=False, interval=0.5, poll=2.0, out=print, rounds=None):
    """Send the plugin now and again at every save, printing what the app says and what the plugin does there.

    ``rounds`` stops after that many passes of the loop (for tests). Returns 0,
    or 1 when the last send failed and ``once`` is set.
    """
    from .cli import run_examples

    last = None
    key = None
    since = None
    next_poll = 0.0
    passes = 0
    failed = False
    while True:
        stamp = _stamp(folder)
        if stamp != last:
            last = stamp
            out(f"\n[{time.strftime('%H:%M:%S')}] {folder}")
            files = read_folder(folder)
            problems = check_package(files)
            if problems:
                failed = True
                for problem in problems:
                    out(f"  ✗ {problem}")
            else:
                _, bad, lines = run_examples(files, folder)
                if bad:
                    out("\n".join(line for line in lines if "✗" in line))
                    out("  (examples fail here; sending anyway so you can see it in the app)")
                try:
                    answer = send_dev(base, token, files)
                except LinkError as error:
                    failed = True
                    if error.status in (401,):
                        out(f"  ✗ {error}")
                        return 2
                    out(f"  ✗ {error}")
                    for problem in error.problems:
                        out(f"    - {problem}")
                else:
                    failed = False
                    extension = answer.get("extension", {})
                    plugin = answer.get("plugin", {})
                    key = extension.get("key", key)
                    if since is None:  # later sends keep the last line shown, so no call is lost between two saves
                        since = extension.get("updated_at") or time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                    out(f"  ✓ {plugin.get('name')} {plugin.get('version')} is live as “{key}” and switched {extension.get('status', 'on')}")
                    for line in _summary(plugin):
                        out(f"    {line}")
                    for line in _warnings(plugin):
                        out(f"    note: {line}")
                    for line in key_lines(answer):
                        out(f"    {line}")
                    expires = (answer.get("link") or {}).get("expiresAt")
                    if expires:
                        out(f"    the live link switches itself off at {expires}")
            sys.stdout.flush()
            if once:
                return 1 if failed else 0
        if key and time.time() >= next_poll:
            next_poll = time.time() + poll
            try:
                answer = request(base, token, "GET", f"/api/plugins/dev?key={urllib.parse.quote(key)}" + (f"&since={urllib.parse.quote(since)}" if since else ""))
            except LinkError as error:
                if error.code == "dev_link_off":
                    out(f"  ✗ {error}")
                    key = None
            else:
                for log in answer.get("logs", []):
                    out(format_log(log))
                    since = log.get("created_at", since)
        passes += 1
        if rounds is not None and passes >= rounds:
            return 1 if failed else 0
        time.sleep(interval)
