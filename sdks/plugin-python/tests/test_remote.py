"""A plugin that runs at an address: the signed call, the local run and the starters in other languages."""
import hashlib
import hmac
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from sheetbase_plugin import cli, remote
from sheetbase_plugin.package import check_package
from sheetbase_plugin.starters_remote import LANGUAGES, remote_starter_files

SECRET = "sbsk_test"


def make_handler(seen):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            body = self.rfile.read(int(self.headers["content-length"]))
            ts, nonce, given = (self.headers.get(h) for h in ("x-sheetbase-timestamp", "x-sheetbase-nonce", "x-sheetbase-signature"))
            expected = "v1=" + hmac.new(SECRET.encode(), remote.canonical(ts, nonce, self.path, body), hashlib.sha256).hexdigest()
            if not hmac.compare_digest(expected, given or "") or nonce in seen or abs(time.time() - int(ts)) > 300:
                return self.reply(401, {"error": "no"})
            seen.add(nonce)
            call = json.loads(body)
            if call["entry"] == "ops:greet":
                name = call["input"].get("name", "").strip()
                if not name:
                    return self.reply(422, {"error": "Give a name to greet."})
                return self.reply(200, {"rows": [{"greeting": f"Hello, {name}!"}], "logs": ["greeted"]})
            if call["entry"] == "ops:down":
                return self.reply(503, {"error": "busy"})
            return self.reply(200, {"nope": True})

        def reply(self, status, payload):
            data = json.dumps(payload).encode()
            self.send_response(status)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    return Handler


@pytest.fixture
def service():
    seen = set()
    server = HTTPServer(("127.0.0.1", 0), make_handler(seen))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{server.server_port}/sheetbase", seen
    server.shutdown()


def plugin(url, **extra):
    manifest = {
        "id": "acme.greeter",
        "name": "Greeter",
        "version": "1.0.0",
        "description": "Greets.",
        "remote": {"url": url},
        "provides": {
            "operations": [
                {
                    "id": "greet",
                    "title": "Greet",
                    "description": "Greets.",
                    "access": "read",
                    "inputs": [{"name": "name", "type": "text", "required": True}],
                    "outputs": [{"name": "greeting", "type": "text", "required": True}],
                    "run": "ops:greet",
                }
            ]
        },
        "examples": [{"operation": "greet", "input": {"name": "Ada"}, "output": {"greeting": "Hello, Ada!"}}],
        **extra,
    }
    return {"plugin.json": json.dumps(manifest)}


def test_signature_binds_the_body_the_path_and_the_clock():
    body = b'{"a":1}'
    headers = remote.sign(SECRET, "/x", body, "p", "w", now=1_000_000, nonce="n")
    want = hmac.new(SECRET.encode(), remote.canonical("1000000", "n", "/x", body), hashlib.sha256).hexdigest()
    assert headers["x-sheetbase-signature"] == f"v1={want}"
    other = remote.sign(SECRET, "/y", body, "p", "w", now=1_000_000, nonce="n")
    assert other["x-sheetbase-signature"] != headers["x-sheetbase-signature"]
    assert remote.sign(SECRET, "/x", body, "p", "w")["x-sheetbase-nonce"] != remote.sign(SECRET, "/x", body, "p", "w")["x-sheetbase-nonce"]


def test_a_plugin_with_an_address_runs_its_examples_there(service, monkeypatch):
    url, seen = service
    monkeypatch.setenv(remote.SECRET_VARIABLE, SECRET)
    files = plugin(url)
    assert check_package(files) == []
    passed, failed, lines = cli.run_examples(files)
    assert (passed, failed) == (1, 0), lines
    assert len(seen) == 1


def test_a_wrong_key_says_so(service, monkeypatch):
    url, _ = service
    monkeypatch.setenv(remote.SECRET_VARIABLE, "sbsk_other")
    passed, failed, lines = cli.run_examples(plugin(url))
    assert failed == 1 and "signing key" in lines[0]


def test_the_plugins_refusal_is_shown_as_a_refusal(service, monkeypatch):
    url, _ = service
    monkeypatch.setenv(remote.SECRET_VARIABLE, SECRET)
    with pytest.raises(Exception, match="Give a name to greet."):
        cli.run_operation(plugin(url), "greet", {"name": " "})


def test_an_address_that_is_down_or_answers_wrongly_is_an_error_not_a_crash(service, monkeypatch):
    url, _ = service
    monkeypatch.setenv(remote.SECRET_VARIABLE, SECRET)
    host = remote.RemoteHost(url, SECRET)
    with pytest.raises(remote.RemoteError, match="503"):
        host.call_operation("ops:down", {})
    with pytest.raises(remote.RemoteError, match="shape"):
        host.call_operation("ops:other", {})
    with pytest.raises(remote.RemoteError, match="couldn't be reached"):
        remote.RemoteHost("http://127.0.0.1:9/x", SECRET).call_operation("ops:greet", {})


def test_a_missing_key_is_explained(monkeypatch, tmp_path):
    monkeypatch.delenv(remote.SECRET_VARIABLE, raising=False)
    passed, failed, lines = cli.run_examples(plugin("http://127.0.0.1:9/x"), str(tmp_path))
    assert failed == 1 and remote.SECRET_VARIABLE in lines[0]
    (tmp_path / ".env").write_text(f"{remote.SECRET_VARIABLE}={SECRET}\n")
    assert remote.find_secret(str(tmp_path)) == SECRET


@pytest.mark.parametrize("language", sorted(LANGUAGES))
def test_the_starters_are_valid_packages_with_their_own_tests(language, tmp_path):
    files = remote_starter_files(language, str(tmp_path / "my-plugin"))
    assert check_package({k: v for k, v in files.items() if k in ("plugin.json", "README.md")}) == []
    secret = files[".env"].split("\n")[0].split("=")[1]
    assert secret.startswith("sbsk_") and len(secret) > 40
    assert ".env" in files[".gitignore"]
    assert "SHEETBASE_PLUGIN_SECRET" in files["README.md"]
    for source in (files.get("server.mjs"), files.get("main.go")):
        if source:
            assert "timingSafeEqual" in source or "ConstantTimeCompare" in source
            assert "already used" in source


def test_init_writes_a_starter_in_another_language(tmp_path, capsys):
    folder = tmp_path / "counter"
    assert cli.main(["init", str(folder), "--language", "node"]) == 0
    assert (folder / "server.mjs").exists() and (folder / "plugin.json").exists()
    assert cli.main(["validate", str(folder)]) == 0
    assert cli.main(["init", str(tmp_path / "x"), "--language", "cobol"]) == 2
    assert cli.main(["init", str(tmp_path / "y"), "--language", "go", "--kind", "block"]) == 2
