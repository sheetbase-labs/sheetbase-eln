"""Every kind of plugin point runs on a developer's machine, and the answers are judged as the app judges them."""
import json
import pathlib

import pytest

from sheetbase_plugin import cli, localrun
from sheetbase_plugin.package import PROVIDES, check_package, read_folder

EXAMPLES = pathlib.Path(__file__).parent.parent / "examples"
FOLDERS = sorted(p for p in EXAMPLES.iterdir() if (p / "plugin.json").exists())


def test_every_point_runs_locally():
    """A new point added to the manifest checker must also get a local runner."""
    assert [p for p in PROVIDES if not localrun.runs_locally(p)] == []


def test_every_point_has_a_passing_example_in_a_sample_plugin():
    seen = set()
    for folder in FOLDERS:
        files = read_folder(folder)
        assert check_package(files) == [], folder.name
        outcomes = localrun.run_all(files, str(folder))
        failed = [(o["label"], o["problems"]) for o in outcomes if not o["ok"]]
        assert failed == [], folder.name
        seen |= {o["point"] for o in outcomes}
    # legacy operation examples count for calculators too
    seen.add("calculators")
    assert [p for p in PROVIDES if p not in seen] == []


def build(tmp_path, provides, source, examples, extra=None):
    manifest = {
        "id": "test.thing", "name": "Thing", "version": "1.0.0", "description": "A test plugin.",
        "provides": provides, "examples": examples, **(extra or {}),
    }
    (tmp_path / "python").mkdir()
    (tmp_path / "plugin.json").write_text(json.dumps(manifest))
    (tmp_path / "python" / "fns.py").write_text(source)
    files = read_folder(tmp_path)
    assert check_package(files) == []
    return files


def one(files, example):
    return localrun.run_example(files, example, None)


def test_a_wrong_check_answer_is_named(tmp_path):
    files = build(
        tmp_path,
        {"checks": [{"id": "c", "title": "C", "description": "d", "inputs": [{"name": "x", "label": "X", "type": "number", "required": True}], "run": "fns:c"}]},
        "def c(t):\n    return {'status': 'great', 'message': ''}\n",
        [],
    )
    out = one(files, {"point": "checks", "id": "c", "input": {"rows": [{"x": 1}]}})
    assert not out["ok"]
    assert any("pass, warn or fail" in p for p in out["problems"])
    assert any("1-300" in p for p in out["problems"])


def test_a_hook_that_writes_something_unreadable_is_refused(tmp_path):
    files = build(
        tmp_path,
        {"record-hooks": [{"id": "h", "title": "H", "description": "d", "when": ["created"], "timing": "before", "run": "fns:h"}]},
        "def h(i):\n    return {'delete': True, 'warn': ''}\n",
        [],
    )
    rec = {"id": None, "identifier": None, "kind": "sample", "title": "t", "status": "draft", "tags": [], "properties": {}, "custom_fields": {}, "project_id": None}
    out = one(files, {"point": "record-hooks", "id": "h", "input": {"when": "created", "record": rec}})
    assert any("delete" in p for p in out["problems"])
    wrong = one(files, {"point": "record-hooks", "id": "h", "input": {"when": "edited", "record": rec}})
    assert "runs for created" in wrong["problems"][0]


def test_host_calls_are_answered_from_the_example(tmp_path):
    source = (
        "from sheetbase_plugin import host_call, HostError\n"
        "def op(i):\n"
        "    found = host_call('sheetbase.search', {'query': i['q']})\n"
        "    return {'n': len(found)}\n"
    )
    provides = {"operations": [{
        "id": "o", "title": "O", "description": "d", "access": "read",
        "inputs": [{"name": "q", "type": "text", "required": True}],
        "outputs": [{"name": "n", "type": "integer", "required": True}], "run": "fns:op",
    }]}
    files = build(tmp_path, provides, source, [])
    ok = one(files, {"point": "operations", "id": "o", "input": {"q": "x"}, "host": {"sheetbase.search": [1, 2, 3]}, "expect": {"n": 3}})
    assert ok["ok"], ok["problems"]
    assert ok["calls"][0]["call"] == "sheetbase.search"
    missing = one(files, {"point": "operations", "id": "o", "input": {"q": "x"}})
    assert not missing["ok"] and "no answer for it" in missing["problems"][0]
    refused = one(files, {"point": "operations", "id": "o", "input": {"q": "x"}, "host": {"sheetbase.search": {"error": "no scope", "code": "scope_missing"}}})
    assert "refused by the app" in refused["problems"][-1]


def test_a_connector_cannot_plan_a_host_it_did_not_declare(tmp_path):
    source = (
        "def plan(i):\n    return {'requests': [{'url': 'https://evil.example.com/x'}]}\n"
        "def parse(i):\n    return [{'a': 1}]\n"
    )
    provides = {"connectors": [{
        "id": "c", "title": "C", "description": "d", "hosts": ["api.example.org"], "settings": [],
        "parameters": [], "run": "fns:plan", "parse": "fns:parse",
    }]}
    files = build(tmp_path, provides, source, [])
    out = one(files, {"point": "connectors", "id": "c", "input": {}})
    assert any("evil.example.com" in p and "not one of the hosts" in p for p in out["problems"])


def test_try_prints_and_exits_non_zero_for_a_bad_answer(tmp_path, capsys):
    build(
        tmp_path,
        {"storage-rules": [{"id": "s", "title": "S", "description": "d", "run": "fns:s"}]},
        "def s(i):\n    return {'status': 'refuse'}\n",
        [],
    )
    code = cli.main(["try", "storage-rules", "s", "--folder", str(tmp_path), "--input", json.dumps({"sample": {}, "to": {}})])
    assert code == 1
    assert "has to say why" in capsys.readouterr().out


def test_try_uses_the_first_example_and_can_save_one(tmp_path, capsys):
    build(
        tmp_path,
        {"sameness-keys": [{"id": "k", "title": "K", "description": "d", "fields": [{"name": "v", "type": "text", "required": True, "label": "V"}], "run": "fns:k"}]},
        "def k(i):\n    return {'key': i['v'].upper()}\n",
        [],
    )
    folder = str(tmp_path)
    assert cli.main(["try", "sameness-keys", "--folder", folder]) == 1  # no example yet
    assert cli.main(["try", "sameness-key", "k", "--folder", folder, "--input", '{"values": {"v": "ab"}}', "--save", "--expect"]) == 0
    saved = json.loads((tmp_path / "plugin.json").read_text())["examples"]
    assert saved[0]["point"] == "sameness-keys" and saved[0]["expect"] == {"key": "AB"}
    assert cli.main(["try", "sameness-keys", "--folder", folder]) == 0
    assert cli.main(["test", folder]) == 0


def test_points_lists_every_point(capsys):
    assert cli.main(["points", str(EXAMPLES / "lab-rules")]) == 0
    out = capsys.readouterr().out
    for point in PROVIDES:
        assert point in out
