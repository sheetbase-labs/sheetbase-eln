"""Names for what Sheetbase hands a plugin function and what it takes back, for type checkers.

Annotate your functions with these and an editor tells you when a key is wrong::

    from sheetbase_plugin.types import ScreenPayload, ScreenResult

    def screen(payload: ScreenPayload) -> ScreenResult: ...

Each is a plain dictionary at run time. The full list of keys for every point is
in ``docs/api/plugin-reference.md``.
"""
from __future__ import annotations

from typing import Any, Optional, TypedDict, Union


class ScreenEvent(TypedDict):
    action: str
    values: dict[str, Any]


class ScreenPayload(TypedDict):
    """What a block or panel screen is handed."""

    context: dict[str, Any]
    state: Any
    event: Optional[ScreenEvent]


class _ScreenResultMore(TypedDict, total=False):
    state: Any
    notice: dict[str, str]


class ScreenResult(_ScreenResultMore):
    view: dict[str, Any]


class RowsPayload(TypedDict):
    """What a row action or column action is handed: the chosen rows."""

    rows: list[dict[str, Any]]


class Download(TypedDict):
    filename: str
    mime: str
    text: str


class ActionResult(TypedDict, total=False):
    notice: dict[str, str]
    view: dict[str, Any]
    download: Download


class CheckResult(TypedDict, total=False):
    status: str  # "pass", "warn" or "fail"
    message: str


class StorageAnswer(TypedDict, total=False):
    status: str  # "ok", "warn" or "refuse"
    message: str


class SearchHit(TypedDict, total=False):
    id: str
    score: float
    snippet: str


class SearchAnswer(TypedDict, total=False):
    hits: list[SearchHit]
    nearest: dict[str, Any]


class HttpRequest(TypedDict, total=False):
    url: str
    method: str
    headers: dict[str, str]
    json: Any


class RequestPlan(TypedDict):
    """What a connector, publisher or channel returns first: the calls Sheetbase should make."""

    requests: list[HttpRequest]


class HttpResponse(TypedDict):
    status: int
    json: Any


class ParseInput(TypedDict, total=False):
    responses: list[HttpResponse]
    parameters: dict[str, Any]
    destination: str


Rows = list[dict[str, Any]]
Number = Union[int, float]
