"""Read a Sheetbase workspace's open tables over its Iceberg REST catalogue."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Iterator

import fsspec
import pyarrow as pa
from pyiceberg.catalog import Catalog, load_catalog
from pyiceberg.io.fsspec import FsspecFileIO

from .meaning import ColumnMeaning, parse_column_doc

TOKEN_PROPERTY = "sheetbase.token"


class BearerFileIO(FsspecFileIO):
    """Open tables are served over https and need the same login as the catalogue."""

    def __init__(self, properties: dict[str, str]) -> None:
        super().__init__(properties)
        token = properties.get(TOKEN_PROPERTY) or properties.get("token")

        def web(_props: dict[str, str]) -> Any:
            return fsspec.filesystem("https", headers={"Authorization": f"Bearer {token}"})

        self._scheme_to_fs["https"] = web
        self._scheme_to_fs["http"] = web


@dataclass(frozen=True)
class Version:
    snapshot_id: int
    saved_at_ms: int
    saved_by: str | None
    message: str | None


@dataclass
class TableInfo:
    """One open table: what it holds, how to key it, and what its columns mean."""

    name: str
    # 'model_view' (current records), 'dataset' (saved versions) or
    # 'dataset_live' (the working copy of a dataset).
    kind: str
    primary_key: str | None
    comment: str | None
    snapshot_id: int | None
    columns: dict[str, ColumnMeaning] = field(default_factory=dict)
    arrow_types: dict[str, pa.DataType] = field(default_factory=dict)
    # The column comment as written, for destinations that keep one line per column.
    docs: dict[str, str | None] = field(default_factory=dict)


def _guess_kind(name: str, comment: str | None) -> str:
    # Tables written before the app labelled them: read it from the comment.
    if comment and comment.startswith("Saved versions of the dataset"):
        return "dataset"
    if comment and comment.startswith("LIVE working copy"):
        return "dataset_live"
    return "dataset_live" if name.endswith("_live") else "model_view"


def _guess_key(column_names: list[str]) -> str | None:
    for candidate in ("row_id", "id"):
        if candidate in column_names:
            return candidate
    return None


class SheetbaseLake:
    def __init__(self, url: str, workspace_id: str, token: str) -> None:
        self.url = url.rstrip("/")
        self.workspace_id = workspace_id
        self.catalog: Catalog = load_catalog(
            "sheetbase",
            type="rest",
            uri=f"{self.url}/api/lake/iceberg/{workspace_id}",
            token=token,
            **{"py-io-impl": f"{__name__}.BearerFileIO", TOKEN_PROPERTY: token},
        )

    def table_names(self) -> list[str]:
        """Table names, without the old names a renamed table still answers to."""
        return sorted(name for _ns, name in self.catalog.list_tables("main"))

    def table(self, name: str) -> Any:
        return self.catalog.load_table(f"main.{name}")

    def describe(self, name: str) -> TableInfo:
        table = self.table(name)
        props = table.properties
        comment = props.get("comment")
        fields = table.schema().fields
        names = [f.name for f in fields]
        snapshot = table.current_snapshot()
        arrow = table.schema().as_arrow()

        return TableInfo(
            name=name,
            kind=props.get("sheetbase.kind") or _guess_kind(name, comment),
            primary_key=props.get("sheetbase.primary-key") or _guess_key(names),
            comment=comment,
            snapshot_id=snapshot.snapshot_id if snapshot else None,
            columns={f.name: parse_column_doc(f.doc) for f in fields},
            arrow_types={f.name: arrow.field(f.name).type for f in fields},
            docs={f.name: f.doc for f in fields},
        )

    def versions(self, name: str, after: int | None = None) -> list[Version]:
        """Saved versions of a dataset, oldest first, optionally only newer ones."""
        out: list[Version] = []
        for snap in self.table(name).snapshots():
            if after is not None and snap.snapshot_id <= after:
                continue
            extra = snap.summary.additional_properties if snap.summary else {}
            out.append(
                Version(
                    snapshot_id=snap.snapshot_id,
                    saved_at_ms=snap.timestamp_ms,
                    saved_by=extra.get("sheetbase.author"),
                    message=extra.get("sheetbase.message"),
                )
            )
        return sorted(out, key=lambda v: v.snapshot_id)

    def batches(self, name: str, snapshot_id: int | None = None) -> Iterator[pa.RecordBatch]:
        """Rows of a table, streamed, at the current or a given snapshot."""
        scan = self.table(name).scan(snapshot_id=snapshot_id)
        yield from scan.to_arrow_batch_reader()
