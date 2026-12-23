"""Against a running Sheetbase with open tables on. Set SHEETBASE_URL,
SHEETBASE_WORKSPACE and SHEETBASE_LAKE_TOKEN to run it; skipped otherwise."""

import os

import dlt
import pytest

from phlo_sheetbase import sheetbase_source

URL = os.environ.get("SHEETBASE_URL")
WS = os.environ.get("SHEETBASE_WORKSPACE")
TOKEN = os.environ.get("SHEETBASE_LAKE_TOKEN")

pytestmark = pytest.mark.skipif(not (URL and WS and TOKEN), reason="no live Sheetbase configured")


def test_loads_tables_with_meaning(tmp_path):
    p = dlt.pipeline("live", destination=dlt.destinations.duckdb(str(tmp_path / "l.duckdb")),
                     dataset_name="lab", pipelines_dir=str(tmp_path / "pl"))
    p.run(sheetbase_source(url=URL, workspace_id=WS, token=TOKEN))
    with p.sql_client() as c:
        tables = c.execute_sql("select count(*) from lab.sheetbase_tables")[0][0]
        units = c.execute_sql("select count(*) from lab.sheetbase_columns where unit is not null")[0][0]
    assert tables > 0 and units > 0
