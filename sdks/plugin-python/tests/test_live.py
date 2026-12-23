"""The live link and install commands talk to a Sheetbase over HTTP; a stand-in server plays the app."""
import json
import threading
import zipfile
import io
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from sheetbase_plugin import cli, live

EXTENSION = {"id": "e1", "key": "cell-count", "status": "enabled", "updated_at": "2026-12-23T10:00:00Z"}
PLUGIN = {
    "name": "Cell count", "version": "1.0.0",
    "adds": [{"point": "operations", "items": [{"id": "viability"}]}],
    "python": {"network": ["api.example.org"], "requirements": []}, "permissions": ["projects:read"],
}


class FakeApp:
    def __init__(self):
        self.calls = []
        self.answers = {}  # (method, path-prefix) -> (status, body)
        app = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def _answer(self):
                length = int(self.headers.get("content-length") or 0)
                body = self.rfile.read(length)
                app.calls.append((self.command, self.path, self.headers.get("authorization"), body))
                for (method, prefix), (status, payload) in app.answers.items():
                    if method == self.command and self.path.startswith(prefix):
                        data = json.dumps(payload).encode()
                        self.send_response(status)
                        self.send_header("content-type", "application/json")
                        self.send_header("content-length", str(len(data)))
                        self.end_headers()
                        self.wfile.write(data)
                        return
                self.send_response(404)
                self.end_headers()

            do_GET = do_POST = _answer

        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        self.address = f"http://127.0.0.1:{self.server.server_port}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()


@pytest.fixture
def app():
    fake = FakeApp()
    yield fake
    fake.close()


@pytest.fixture
def folder(tmp_path):
    assert cli.main(["init", str(tmp_path / "p")]) == 0
    return str(tmp_path / "p")


def test_dev_sends_a_packed_plugin_with_the_token_and_prints_what_happened(app, folder, capsys):
    app.answers[("POST", "/api/plugins/dev")] = (200, {"extension": EXTENSION, "plugin": PLUGIN, "link": {"expiresAt": "2026-12-24T10:00:00Z"}})
    code = cli.main(["dev", folder, "--to", app.address, "--token", "sbk_secret", "--once"])
    out = capsys.readouterr().out
    assert code == 0
    assert "live as “cell-count” and switched enabled" in out
    assert "operations: viability" in out
    assert "may reach the network: api.example.org" in out
    assert "switches itself off at 2026-12-24T10:00:00Z" in out
    assert "sbk_secret" not in out
    method, path, auth, body = app.calls[0]
    assert (method, path, auth) == ("POST", "/api/plugins/dev", "Bearer sbk_secret")
    assert "plugin.json" in zipfile.ZipFile(io.BytesIO(body)).namelist()


def test_a_switched_off_link_is_explained_and_not_fatal(app, folder, capsys):
    app.answers[("POST", "/api/plugins/dev")] = (403, {"error": {"code": "dev_link_off", "message": "The live link is off for this workspace."}})
    assert cli.main(["dev", folder, "--to", app.address, "--token", "t", "--once"]) == 1
    assert "The live link is off for this workspace." in capsys.readouterr().out


def test_a_refused_token_stops_the_loop(app, folder, capsys):
    app.answers[("POST", "/api/plugins/dev")] = (401, {"error": {"code": "invalid_token", "message": "Use a personal API token with the plugins:dev scope."}})
    assert live.watch(folder, app.address, "bad", once=False, interval=0.01) == 2
    assert "plugins:dev" in capsys.readouterr().out


def test_a_broken_plugin_is_not_sent(app, folder, capsys):
    with open(f"{folder}/plugin.json", "w") as handle:
        handle.write("{ not json")
    assert cli.main(["dev", folder, "--to", app.address, "--token", "t", "--once"]) == 1
    assert app.calls == []
    assert "plugin.json is not valid JSON" in capsys.readouterr().out


def test_the_plugins_calls_are_printed_as_they_arrive(app, folder, capsys):
    app.answers[("POST", "/api/plugins/dev")] = (200, {"extension": EXTENSION, "plugin": PLUGIN})
    logs = [
        {"ok": True, "kind": "operation", "entry": "ops:greet", "duration_ms": 12, "output": ["hello"], "created_at": "2026-12-23T10:00:01Z"},
        {"ok": False, "kind": "operation", "entry": "ops:greet", "duration_ms": 3, "error": "Give a name to greet.", "output": [], "created_at": "2026-12-23T10:00:02Z"},
    ]
    app.answers[("GET", "/api/plugins/dev?key=cell-count")] = (200, {"logs": logs})
    live.watch(folder, app.address, "t", interval=0.01, poll=0, rounds=3)
    out = capsys.readouterr().out
    assert "✓ operation ops:greet (12 ms)" in out and "| hello" in out
    assert "✗ operation ops:greet (3 ms)" in out and "Give a name to greet." in out
    gets = [c for c in app.calls if c[0] == "GET"]
    assert "since=2026-12-23T10%3A00%3A00Z" in gets[0][1]


def test_install_check_and_install(app, folder, capsys):
    app.answers[("POST", "/api/plugins/install?mode=check")] = (200, {"plugin": PLUGIN})
    app.answers[("POST", "/api/plugins/install?mode=install&acknowledge=1")] = (200, {"plugin": PLUGIN, "extension": EXTENSION})
    assert cli.main(["install", folder, "--to", app.address, "--token", "t", "--check"]) == 0
    assert "would install (nothing was stored)" in capsys.readouterr().out
    assert cli.main(["install", folder, "--to", app.address, "--token", "t"]) == 0
    assert "stays switched off until an administrator reviews it" in capsys.readouterr().out


def test_link_on_off_and_status(app, capsys):
    app.answers[("POST", "/api/plugins/dev-link")] = (200, {"link": {"enabled": True, "expiresAt": "2026-12-24T10:00:00Z"}})
    app.answers[("GET", "/api/plugins/dev-link")] = (200, {"link": {"enabled": False}})
    assert cli.main(["link", "on", "--to", app.address, "--token", "t", "--hours", "4"]) == 0
    assert json.loads(app.calls[-1][3]) == {"enabled": True, "hours": 4}
    assert "on until 2026-12-24T10:00:00Z" in capsys.readouterr().out
    assert cli.main(["link", "status", "--to", app.address, "--token", "t"]) == 0
    assert "link is off" in capsys.readouterr().out


def test_the_token_has_to_come_from_somewhere(monkeypatch, capsys, folder):
    monkeypatch.delenv("SHEETBASE_TOKEN", raising=False)
    assert cli.main(["dev", folder, "--to", "https://lab.example", "--once"]) == 2
    assert "SHEETBASE_TOKEN" in capsys.readouterr().err


def test_addresses():
    assert live.base_address("lab.example/") == "https://lab.example"
    assert live.base_address("localhost:3000") == "http://localhost:3000"
    assert live.base_address("https://lab.example") == "https://lab.example"


def test_a_stored_token_is_exchanged_and_asked_again_when_refused(app, folder, capsys):
    exchanges = []

    class Answers(dict):
        pass

    app.answers[("POST", "/api/token")] = (200, {"token": "a.b.c"})
    app.answers[("POST", "/api/plugins/dev")] = (200, {"extension": EXTENSION, "plugin": PLUGIN})
    assert cli.main(["dev", folder, "--to", app.address, "--token", "sb_secret", "--once"]) == 0
    exchange = next(c for c in app.calls if c[1] == "/api/token")
    assert json.loads(exchange[3]) == {"credential": "sb_secret", "scopes": ["plugins:dev"]}
    send = next(c for c in app.calls if c[1] == "/api/plugins/dev")
    assert send[2] == "Bearer a.b.c"
    assert "sb_secret" not in capsys.readouterr().out
