"""The source against a fake lake, loaded into a real DuckDB through dlt."""

from __future__ import annotations

import dlt
import duckdb
import pyarrow as pa
import pytest

from phlo_sheetbase import sheetbase_source
from phlo_sheetbase.client import TableInfo, Version
from phlo_sheetbase.meaning import parse_column_doc


class FakeLake:
    def __init__(self) -> None:
        self.snapshot = {"samples": 1, "ds": 2}
        self.rows = {"samples": [("a", 1.0), ("b", 2.0)]}
        self.version_rows = {2: [(1, 10.0)], 3: [(1, 11.0), (2, 12.0)]}
        self.version_list = [Version(2, 1_700_000_000_000, "Ana", 'Saved version "first"')]
        self.reads: list[tuple[str, int | None]] = []

    def table_names(self):
        return ["ds", "samples"]

    def describe(self, name):
        if name == "samples":
            docs = {"id": "Record id", "conc": "Concentration | unit: mg/mL (UCUM mg/mL) | How much."}
            types = {"id": pa.string(), "conc": pa.float64()}
            return TableInfo(name, "model_view", "id", "Current samples", self.snapshot[name],
                             {k: parse_column_doc(v) for k, v in docs.items()}, types)
        docs = {"row_id": "Row", "reading": "Reading | unit: AU"}
        types = {"row_id": pa.int64(), "reading": pa.float64()}
        return TableInfo("ds", "dataset", "row_id", "Saved versions", self.snapshot["ds"],
                         {k: parse_column_doc(v) for k, v in docs.items()}, types)

    def versions(self, name, after=None):
        return [v for v in self.version_list if after is None or v.snapshot_id > after]

    def batches(self, name, snapshot_id=None):
        self.reads.append((name, snapshot_id))
        if name == "samples":
            ids, conc = zip(*self.rows["samples"]) if self.rows["samples"] else ((), ())
            yield pa.RecordBatch.from_pydict({"id": list(ids), "conc": list(conc)})
        else:
            ids, reading = zip(*self.version_rows[snapshot_id])
            yield pa.RecordBatch.from_pydict({"row_id": list(ids), "reading": list(reading)})


@pytest.fixture
def pipeline(tmp_path):
    return dlt.pipeline("t", destination=dlt.destinations.duckdb(str(tmp_path / "t.duckdb")),
                        dataset_name="lab", pipelines_dir=str(tmp_path / "pl"))


def load(pipeline, lake, **kw):
    pipeline.run(sheetbase_source(url="http://x", workspace_id="w", token="t", lake=lake, **kw))
    return pipeline.last_trace.last_normalize_info.row_counts


def q(pipeline, sql):
    with pipeline.sql_client() as c:
        return c.execute_sql(sql)


def test_first_load_names_meaning_and_hints(pipeline):
    lake = FakeLake()
    counts = load(pipeline, lake)

    assert counts["samples"] == 2 and counts["ds"] == 1
    assert q(pipeline, "select count(*) from lab.samples") == [(2,)]

    cols = q(pipeline, "select table_name, column_name, label, unit, ucum, description from lab.sheetbase_columns where unit is not null order by 1, 2")
    assert cols == [
        ("ds", "reading", "Reading", "AU", None, None),
        ("samples", "conc", "Concentration", "mg/mL", "mg/mL", "How much."),
    ]

    hint = pipeline.default_schema.get_table_columns("samples")["conc"]
    assert hint["x-unit"] == "mg/mL" and hint["x-ucum"] == "mg/mL"
    assert hint["description"] == "Concentration | How much."


def test_version_rows_carry_who_and_when(pipeline):
    load(pipeline, FakeLake())
    rows = q(pipeline, "select row_id, _sheetbase_snapshot_id, _sheetbase_saved_by, _sheetbase_version from lab.ds")
    assert rows == [(1, 2, "Ana", 'Saved version "first"')]


def test_nothing_changed_loads_no_table_rows(pipeline):
    lake = FakeLake()
    load(pipeline, lake)
    lake.reads.clear()
    counts = load(pipeline, lake)

    assert lake.reads == []
    assert "samples" not in counts and "ds" not in counts
    assert counts["sheetbase_columns"] == 4


def test_changed_table_replaces_so_deletes_follow(pipeline):
    lake = FakeLake()
    load(pipeline, lake)
    lake.snapshot["samples"] = 5
    lake.rows["samples"] = [("a", 9.0)]

    counts = load(pipeline, lake)
    assert counts["samples"] == 1 and "ds" not in counts
    assert q(pipeline, "select id, conc from lab.samples") == [("a", 9.0)]


def test_new_version_appends_only_that_version(pipeline):
    lake = FakeLake()
    load(pipeline, lake)
    lake.snapshot["ds"] = 3
    lake.version_list.append(Version(3, 1_700_000_100_000, "Bo", 'Saved version "second"'))
    lake.reads.clear()

    counts = load(pipeline, lake)
    assert lake.reads == [("ds", 3)]
    assert counts["ds"] == 2
    assert q(pipeline, "select _sheetbase_snapshot_id, count(*) from lab.ds group by 1 order by 1") == [(2, 1), (3, 2)]


def test_tables_and_versions_options(pipeline):
    lake = FakeLake()
    counts = load(pipeline, lake, tables=["samples"], versions=False)
    assert "ds" not in counts and counts["samples"] == 2
    assert q(pipeline, "select count(*) from lab.sheetbase_tables") == [(1,)]
