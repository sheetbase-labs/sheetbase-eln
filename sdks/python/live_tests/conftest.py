"""Fixtures for the live tests: the SDK against a real local API.

These run only when ``SHEETBASE_LIVE_URL`` is set. ``tests/api/python-sdk.test.ts``
in the app repository starts the API on an isolated database, creates a
personal credential with every scope and runs this folder against it.
"""
from __future__ import annotations

import os
import uuid
from typing import Iterator

import pytest

from sheetbase import SheetbaseClient

ALL_SCOPES = [
    f"{area}:{mode}"
    for area in (
        "projects", "datasets", "schema", "sheets", "models", "templates", "reviews",
        "files", "webhooks", "agent_operations", "pipelines", "lab", "facility",
        "admin", "people",
    )
    for mode in ("read", "write")
]


def pytest_collection_modifyitems(config: pytest.Config, items: list[pytest.Item]) -> None:
    if os.environ.get("SHEETBASE_LIVE_URL"):
        return
    skip = pytest.mark.skip(reason="SHEETBASE_LIVE_URL is not set: no local API to talk to")
    for item in items:
        item.add_marker(skip)


@pytest.fixture(scope="session")
def client() -> Iterator[SheetbaseClient]:
    with SheetbaseClient(
        base_url=os.environ["SHEETBASE_LIVE_URL"],
        credential=os.environ["SHEETBASE_LIVE_CREDENTIAL"],
        scopes=ALL_SCOPES + ["schema:publish"],
    ) as c:
        yield c


@pytest.fixture(scope="session")
def workspace_id() -> str:
    return os.environ["SHEETBASE_LIVE_WORKSPACE_ID"]


@pytest.fixture(scope="session")
def project_id() -> str:
    return os.environ["SHEETBASE_LIVE_PROJECT_ID"]


@pytest.fixture(scope="session")
def user_id() -> str:
    return os.environ["SHEETBASE_LIVE_USER_ID"]


@pytest.fixture
def unique() -> str:
    return uuid.uuid4().hex[:8]


@pytest.fixture(scope="session")
def submissions() -> list[dict[str, str]]:
    """Three submissions the test harness made for review, by someone else, with the SDK user as reviewer."""
    import json

    return json.loads(os.environ["SHEETBASE_LIVE_SUBMISSIONS"])
