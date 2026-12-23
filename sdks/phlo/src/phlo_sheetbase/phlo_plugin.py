"""Phlo's view of the Sheetbase source.

Phlo finds this class through the ``phlo.plugins.sources`` entry point, so with
``phlo-sheetbase`` installed ``sheetbase`` is a source it can name. A Phlo
ingestion asset then asks for one table at a time::

    from phlo_dlt import phlo_ingestion
    from phlo_sheetbase.phlo_plugin import SheetbaseSourcePlugin

    lab = SheetbaseSourcePlugin()
    CONFIG = {"url": "https://lab.example", "workspace_id": "...", "token": "...", "table": "samples"}

    @phlo_ingestion(table_name="samples", unique_key="id", group="sheetbase",
                    table_schema=lab.table_schema(CONFIG))
    def samples(partition_date: str):
        return lab.fetch_data(CONFIG)

For loading every table at once with state, units and descriptions, use
:func:`phlo_sheetbase.sheetbase_source` as an ordinary dlt source instead.
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pyarrow as pa
from phlo.plugins.base import PluginMetadata, SourceConnectorPlugin

from . import __version__
from .client import SheetbaseLake


def _phlo_type(arrow: pa.DataType) -> str:
    if pa.types.is_integer(arrow):
        return "int"
    if pa.types.is_floating(arrow):
        return "float"
    if pa.types.is_boolean(arrow):
        return "boolean"
    if pa.types.is_timestamp(arrow):
        return "timestamp"
    if pa.types.is_date(arrow):
        return "date"
    return "string"


def _lake(config: dict[str, Any]) -> SheetbaseLake:
    return SheetbaseLake(config["url"], config["workspace_id"], config["token"])


class SheetbaseSourcePlugin(SourceConnectorPlugin):
    @property
    def metadata(self) -> PluginMetadata:
        return PluginMetadata(
            name="sheetbase",
            version=__version__,
            description="A lab's Sheetbase open tables, with units, descriptions and authors",
            author="Sheetbase",
            tags=["source", "eln", "iceberg"],
            # Phlo refuses plugins that do not say which plugin API they target.
            plugin_api=">=1.0,<2",
        )

    def fetch_data(self, config: dict[str, Any]) -> Iterator[dict[str, Any]]:
        """Rows of ``config['table']`` at its current snapshot (or ``snapshot_id``)."""
        lake = _lake(config)
        for batch in lake.batches(config["table"], config.get("snapshot_id")):
            yield from batch.to_pylist()

    def get_schema(self, config: dict[str, Any]) -> dict[str, str] | None:
        info = _lake(config).describe(config["table"])
        return {name: _phlo_type(t) for name, t in info.arrow_types.items()}

    def table_schema(self, config: dict[str, Any]) -> pa.Schema:
        """The table's columns as a pyarrow schema, for ``@phlo.ingest.dlt(table_schema=…)``."""
        info = _lake(config).describe(config["table"])
        return pa.schema([pa.field(n, t) for n, t in info.arrow_types.items()])

    def test_connection(self, config: dict[str, Any]) -> bool:
        try:
            return bool(_lake(config).table_names())
        except Exception:
            return False
