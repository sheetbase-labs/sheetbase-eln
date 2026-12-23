"""A dlt source for a Sheetbase workspace's open tables.

Every open table becomes one dlt resource named like the table (``samples``,
``elisa_capsid_titre_and_turbidity``), so a destination (Phlo's Iceberg tables
included) gets the readable names the lab already uses. Two small tables ride
along so the meaning of the data lands next to the data:

- ``sheetbase_columns``: table, column, the lab's label, unit, UCUM code and
  description for every column.
- ``sheetbase_tables``: table, kind, key column, comment and the snapshot that
  was loaded.

Each column also carries its meaning as dlt column hints (``description``,
``x-label``, ``x-unit``, ``x-ucum``), which destinations that keep column
comments can pass on.

What loads again is decided by the table's Iceberg snapshot, kept in dlt state:

- Current rows (a model's records, a dataset's ``_live`` copy) load only when
  their snapshot changed, and then replace the destination table, so a deleted
  record is gone there too.
- Saved versions of a dataset load as an append: each version not seen before
  is added in full, tagged ``_sheetbase_snapshot_id``, ``_sheetbase_saved_by``,
  ``_sheetbase_saved_at`` and ``_sheetbase_version``.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Iterable, Iterator

import dlt
import pyarrow as pa

from .client import SheetbaseLake, TableInfo, Version

KIND_VERSIONS = "dataset"


def _state() -> dict[str, Any]:
    """The source's dlt state, or a throwaway dict when no pipeline is active."""
    try:
        return dlt.current.source_state().setdefault("tables", {})
    except Exception:
        return {}


def column_hints(info: TableInfo) -> dict[str, dict[str, Any]]:
    hints: dict[str, dict[str, Any]] = {}
    for name, meaning in info.columns.items():
        hint: dict[str, Any] = {"name": name}
        text = " | ".join(p for p in (meaning.label, meaning.description) if p)
        if text:
            hint["description"] = text
        if meaning.label:
            hint["x-label"] = meaning.label
        if meaning.unit:
            hint["x-unit"] = meaning.unit
        if meaning.ucum:
            hint["x-ucum"] = meaning.ucum
        if name == info.primary_key:
            # Arrow says nullable and dlt makes keys not null; agree with the
            # data rather than warn on every table.
            hint["nullable"] = True
        hints[name] = hint
    return hints


def _tagged(batch: pa.RecordBatch, tags: dict[str, Any]) -> pa.Table:
    table = pa.Table.from_batches([batch])
    for key, value in tags.items():
        table = table.append_column(key, pa.array([value] * table.num_rows))
    return table


def _iso(ms: int) -> datetime:
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc)


def _current_resource(lake: SheetbaseLake, info: TableInfo) -> Any:
    @dlt.resource(
        name=info.name,
        write_disposition="replace",
        primary_key=info.primary_key,
        columns=column_hints(info),
    )
    def rows() -> Iterator[pa.RecordBatch]:
        yield from lake.batches(info.name, info.snapshot_id)
        _state().setdefault(info.name, {})["snapshot_id"] = info.snapshot_id

    return rows()


def _versions_resource(lake: SheetbaseLake, info: TableInfo, new: list[Version]) -> Any:
    hints = column_hints(info)

    @dlt.resource(name=info.name, write_disposition="append", columns=hints)
    def rows() -> Iterator[pa.Table]:
        for version in new:
            tags = {
                "_sheetbase_snapshot_id": version.snapshot_id,
                "_sheetbase_version": version.message,
                "_sheetbase_saved_by": version.saved_by,
                "_sheetbase_saved_at": _iso(version.saved_at_ms),
            }
            for batch in lake.batches(info.name, version.snapshot_id):
                yield _tagged(batch, tags)
            # Remembered per version, so a failed run resumes where it stopped.
            _state().setdefault(info.name, {})["snapshot_id"] = version.snapshot_id

    return rows()


def _meaning_resources(infos: list[TableInfo]) -> list[Any]:
    columns = [
        {
            "table_name": info.name,
            "column_name": column,
            "ordinal": ordinal,
            "label": meaning.label,
            "unit": meaning.unit,
            "ucum": meaning.ucum,
            "description": meaning.description,
            "data_type": str(info.arrow_types.get(column)),
        }
        for info in infos
        for ordinal, (column, meaning) in enumerate(info.columns.items(), start=1)
    ]

    tables = [
        {
            "table_name": info.name,
            "kind": info.kind,
            "primary_key": info.primary_key,
            "comment": info.comment,
            "current_snapshot_id": info.snapshot_id,
        }
        for info in infos
    ]

    return [
        dlt.resource(
            columns,
            name="sheetbase_columns",
            write_disposition="replace",
            primary_key=["table_name", "column_name"],
        ),
        dlt.resource(
            tables,
            name="sheetbase_tables",
            write_disposition="replace",
            primary_key="table_name",
        ),
    ]


@dlt.source(name="sheetbase")
def sheetbase_source(
    url: str = dlt.config.value,
    workspace_id: str = dlt.config.value,
    token: str = dlt.secrets.value,
    tables: Iterable[str] | None = None,
    exclude: Iterable[str] = (),
    versions: bool = True,
    lake: SheetbaseLake | None = None,
) -> Iterable[Any]:
    """Load a Sheetbase workspace's open tables.

    ``url`` is the app address (``https://lab.example``), ``workspace_id`` the
    workspace, ``token`` a table login's password (Settings > Open data). Pass
    ``tables`` to load a few, ``exclude`` to leave some out, and
    ``versions=False`` to skip the saved versions of datasets. Set them with
    dlt's usual config: ``SOURCES__SHEETBASE__URL`` and so on.
    """
    lake = lake or SheetbaseLake(url, workspace_id, token)
    wanted = set(tables) if tables is not None else None
    skipped = set(exclude)
    state = _state()
    infos: list[TableInfo] = []
    resources: list[Any] = []

    for name in lake.table_names():
        if name in skipped or (wanted is not None and name not in wanted):
            continue

        info = lake.describe(name)
        infos.append(info)
        seen = state.get(name, {}).get("snapshot_id")

        if info.kind == KIND_VERSIONS:
            if not versions:
                continue
            new = lake.versions(name, after=seen)
            if new:
                resources.append(_versions_resource(lake, info, new))
        elif info.snapshot_id is not None and info.snapshot_id != seen:
            resources.append(_current_resource(lake, info))

    return [*resources, *_meaning_resources(infos)]
