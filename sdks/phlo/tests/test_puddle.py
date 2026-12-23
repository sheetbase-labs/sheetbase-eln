"""Against a running Sheetbase and a Phlo puddle project (DuckLake, no Docker).

Run it from the puddle project folder (so Phlo finds phlo.yaml) with SHEETBASE_URL,
SHEETBASE_WORKSPACE and SHEETBASE_LAKE_TOKEN set. Skipped otherwise."""

import os

import pytest

URL = os.environ.get("SHEETBASE_URL")
WS = os.environ.get("SHEETBASE_WORKSPACE")
TOKEN = os.environ.get("SHEETBASE_LAKE_TOKEN")

pytestmark = pytest.mark.skipif(
    not (URL and WS and TOKEN and os.path.exists("phlo.yaml")), reason="no live Sheetbase or Phlo project here"
)


def test_ducklake_holds_rows_and_their_meaning():
    pytest.importorskip("phlo_ducklake")
    from phlo_ducklake.resource import DuckLakeResource

    from phlo_sheetbase import SheetbaseLake
    from phlo_sheetbase.phlo_load import load_into_phlo

    load_into_phlo(SheetbaseLake(URL, WS, TOKEN), namespace="sheetbase_test", store="ducklake")

    resource = DuckLakeResource()
    with resource.connect(read_only=True) as conn:
        units = conn.execute(
            f"select count(*) from {resource.catalog_name}.sheetbase_test.sheetbase_columns where unit is not null"
        ).fetchone()[0]
        comments = conn.execute(
            "select count(*) from duckdb_columns() where schema_name = 'sheetbase_test' and comment like '%unit:%'"
        ).fetchone()[0]
    assert units > 0 and comments > 0
