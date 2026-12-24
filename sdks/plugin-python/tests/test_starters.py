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


def test_pack_warns_when_an_example_fails(tmp_path, capsys):
    target = tmp_path / "calc"
    assert cli.main(["init", str(target), "--kind", "calculator"]) == 0
    manifest = target / "plugin.json"
    manifest.write_text(manifest.read_text().replace("5.0", "6.0"))
    capsys.readouterr()
    assert cli.main(["pack", str(target), "-o", str(tmp_path / "out.sbplugin")]) == 0
    out = capsys.readouterr().out
    assert "1 example(s) in plugin.json fail" in out
    assert (tmp_path / "out.sbplugin").exists()


def test_a_screen_starter_copies_the_build_tool_so_its_packages_install(tmp_path):
    target = tmp_path / "w"
    assert cli.main(["init", str(target), "--kind", "widget"]) == 0
    assert (target / "ui-src" / ".npmrc").read_text().strip() == "install-links=true"


def test_page_starter_previews_with_host_answers(tmp_path):
    import json as _json

    from sheetbase_plugin.preview import host_stand_in
    from sheetbase_plugin.package import read_folder

    folder = tmp_path / "search-page"
    for path, text in starters.starter_files("page", str(folder)).items():
        target = folder / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")
    files = read_folder(str(folder))
    got = host_stand_in(files, "sheetbase.search", {"query": "x"}, str(folder))
    assert got["output"]["result"][0]["identifier"] == "EXP-1"
    missing = host_stand_in(files, "sheetbase.list_projects", {}, str(folder))
    assert missing["code"] == "no_example_answer" and "tests/host.json" in missing["error"]
    assert "tests" not in _json.dumps(sorted(files))  # never packed


def test_starter_schema_sits_beside_plugin_json(tmp_path):
    files = starters.starter_files("calculator", str(tmp_path / "x"), schema=str(pathlib.Path(starters.__file__).parent / "plugin.schema.json"))
    assert json.loads(files["plugin.json"])["$schema"] == "./plugin.schema.json"
    assert json.loads(files["plugin.schema.json"])["type"] == "object"
