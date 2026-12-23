"""A store for your plugin: small pieces of data kept for the whole lab.

Use it from an operation, a screen's Python function, or a hook::

    from sheetbase_plugin import store

    last = store.get("last-run", default={"count": 0})
    store.put("last-run", {"count": last["count"] + 1})

Each plugin has its own store. You cannot read or write another plugin's, and
Sheetbase removes yours if the plugin is removed. A value is at most 64 KB; a
plugin keeps at most 1,000 keys and 5 MB.

A reaction (an event hook or a hook after a save) may read the store with
``get`` and ``keys``. It keeps data by answering with ``{"store": [...]}``
(see ``keep`` and ``forget``).
"""
from typing import Any, Optional

from . import host_call


def get(key: str, default: Any = None) -> Any:
    """The value kept under ``key``, or ``default`` if there is none."""
    row = host_call("sheetbase.store.get", {"key": key})
    return default if row is None else row["value"]


def get_entry(key: str) -> Optional[dict[str, Any]]:
    """The whole entry (``value``, ``version``, ``size_bytes``, ``updated_at``), or None."""
    return host_call("sheetbase.store.get", {"key": key})


def put(key: str, value: Any, expected_version: Optional[int] = None) -> dict[str, Any]:
    """Keep ``value`` under ``key``. With ``expected_version`` it is refused if the entry changed meanwhile (0: only if new)."""
    arguments: dict[str, Any] = {"key": key, "value": value}
    if expected_version is not None:
        arguments["expected_version"] = expected_version
    return host_call("sheetbase.store.set", arguments)


def delete(key: str) -> None:
    """Remove ``key``. Removing one that is not there does nothing."""
    host_call("sheetbase.store.delete", {"key": key})


def keys(prefix: str = "", limit: int = 100) -> list[dict[str, Any]]:
    """Entries whose key starts with ``prefix``, in key order."""
    return host_call("sheetbase.store.list", {"prefix": prefix, "limit": limit})


# For a reaction's answer ---------------------------------------------------

def keep(key: str, value: Any) -> dict[str, Any]:
    """An entry for a reaction's ``store`` answer that keeps ``value``."""
    return {"key": key, "value": value}


def forget(key: str) -> dict[str, Any]:
    """An entry for a reaction's ``store`` answer that removes ``key``."""
    return {"key": key, "remove": True}


def act(key: str, action: str, **arguments: Any) -> dict[str, Any]:
    """An entry for a reaction's ``acts`` answer: ask Sheetbase to run an app action.

    ``key`` names this act so a retry never makes the change twice. The action
    runs as the person whose change set the reaction off, under the workspace's
    agent permissions: it may run now, wait in that person's Inbox for them to
    approve it, or be refused. The plugin needs the permission the action needs.
    """
    return {"key": key, "action": action, "arguments": arguments}
