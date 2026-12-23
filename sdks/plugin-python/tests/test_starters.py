"""Every kind of plugin has a starter, and each one passes the same checks as an upload."""
import json
import pathlib

import pytest

from sheetbase_plugin import cli, starters

SCHEMA = pathlib.Path(__file__).parent.parent / "src" / "sheetbase_plugin" / "plugin.schema.json"


@pytest.mark.parametrize("point", starters.POINTS)
def test_each_starter_validates(point, tmp_path, capsys):
    target = str(tmp_path / "my-plugin")
    assert cli.main(["init", target, "--kind", point]) == 0
    assert cli.main(["validate", target]) == 0
    manifest = json.loads((tmp_path / "my-plugin" / "plugin.json").read_text())
    assert list(manifest["provides"]) == [point]


def test_every_point_in_the_schema_has_a_starter():
    schema = json.loads(SCHEMA.read_text())
    assert sorted(schema["properties"]["provides"]["properties"]) == sorted(starters.POINTS)


def test_short_names_and_the_list(tmp_path, capsys):
    assert starters.resolve_kind("block") == "blocks"
    assert starters.resolve_kind("parser") == "instrument-parsers"
    assert starters.resolve_kind(None) == "operations"
    assert starters.resolve_kind("nonsense") is None
    assert cli.main(["init", "--list"]) == 0
    assert "instrument-parsers" in capsys.readouterr().out
    assert cli.main(["init", str(tmp_path / "x"), "--kind", "nonsense"]) == 2


def test_the_plugin_is_named_after_its_folder(tmp_path):
    target = tmp_path / "Retest Tracker"
    assert cli.main(["init", str(target)]) == 0
    manifest = json.loads((target / "plugin.json").read_text())
    assert manifest["id"] == "local.retest-tracker"
    assert manifest["name"] == "Retest Tracker"
    assert manifest["$schema"].endswith("plugin.schema.json")


@pytest.mark.parametrize("point", starters.POINTS)
def test_each_starter_runs_its_example_and_covers_itself(point, tmp_path, capsys):
    target = str(tmp_path / "my-plugin")
    assert cli.main(["init", target, "--kind", point]) == 0
    capsys.readouterr()
    assert cli.main(["test", target]) == 0
    out = capsys.readouterr().out
    assert "1 passed, 0 failed" in out
    assert "no example runs" not in out
