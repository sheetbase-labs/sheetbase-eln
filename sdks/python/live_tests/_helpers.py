from __future__ import annotations

from typing import Any


def first(result: Any) -> dict[str, Any]:
    """An RPC answers one row or a list of one."""
    return result[0] if isinstance(result, list) else result
