"""Phlo finds the source and can call it. Skipped when Phlo is not installed."""

import pytest

pytest.importorskip("phlo")

from phlo.plugins.discovery._plugin_loading import discover_plugins  # noqa: E402
from phlo.plugins.discovery.registry import get_global_registry  # noqa: E402


def test_phlo_discovers_the_sheetbase_source():
    discover_plugins(plugin_type="source_connector", auto_register=True)
    plugin = get_global_registry().get("source_connector", "sheetbase")
    assert plugin is not None
    assert plugin.metadata.name == "sheetbase"
    assert hasattr(plugin, "fetch_data")


def test_connection_failure_is_false_not_an_error():
    from phlo_sheetbase.phlo_plugin import SheetbaseSourcePlugin

    bad = {"url": "http://127.0.0.1:9", "workspace_id": "w", "token": "t"}
    assert SheetbaseSourcePlugin().test_connection(bad) is False
